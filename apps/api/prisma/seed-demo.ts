import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient, type FoodType } from '@prisma/client';
import { seedRbacCatalog } from './seed.js';

interface DemoBranch {
  slug: string;
  name: string;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  latitude: number;
  longitude: number;
  deliveryRadiusKm: number;
  deliveryMinFee: number;
  deliveryRatePerKm: number;
  upiVpa: string | null;
  upiPayeeName: string | null;
}

interface DemoMenuItem {
  name: string;
  categoryName: string;
  description: string | null;
  imageUrl: string | null;
  sellingPrice: number;
  foodType: FoodType;
}

interface DemoRestaurant {
  slug: string;
  name: string;
  logoUrl: string | null;
  currency: string;
  timezone: string;
  branches: DemoBranch[];
  menuItems: DemoMenuItem[];
}

async function main() {
  const prisma = new PrismaClient();
  try {
    await seedRbacCatalog(prisma);

    const existingCount = await prisma.restaurant.count();
    if (existingCount > 0) {
      console.log(`Database already has ${existingCount} restaurant(s); skipping demo seed.`);
      return;
    }

    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const raw = fs.readFileSync(path.join(__dirname, 'demo-restaurants.json'), 'utf8');
    const restaurants = JSON.parse(raw) as DemoRestaurant[];

    for (const r of restaurants) {
      const createdRestaurant = await prisma.restaurant.create({
        data: {
          slug: r.slug,
          name: r.name,
          logoUrl: r.logoUrl,
          currency: r.currency,
          timezone: r.timezone,
          status: 'ACTIVE',
        },
      });

      let firstBranchId: string | null = null;
      for (const b of r.branches) {
        const createdBranch = await prisma.branch.create({
          data: {
            restaurantId: createdRestaurant.id,
            slug: b.slug,
            name: b.name,
            addressLine1: b.addressLine1,
            city: b.city,
            state: b.state,
            postalCode: b.postalCode,
            latitude: b.latitude,
            longitude: b.longitude,
            deliveryRadiusKm: b.deliveryRadiusKm,
            deliveryMinFee: b.deliveryMinFee,
            deliveryRatePerKm: b.deliveryRatePerKm,
            upiVpa: b.upiVpa,
            upiPayeeName: b.upiPayeeName,
            status: 'ACTIVE',
          },
        });
        if (!firstBranchId) {
          firstBranchId = createdBranch.id;
        }
      }

      if (r.menuItems.length > 0) {
        await prisma.menuItem.createMany({
          data: r.menuItems.map((m) => ({
            restaurantId: createdRestaurant.id,
            branchId: firstBranchId,
            name: m.name,
            categoryName: m.categoryName,
            description: m.description,
            imageUrl: m.imageUrl,
            sellingPrice: m.sellingPrice,
            foodType: m.foodType,
            isActive: true,
          })),
        });
      }

      console.log(
        `Seeded ${r.name} (${r.branches.length} branches, ${r.menuItems.length} menu items)`
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Demo seed failed:', err);
  process.exit(1);
});
