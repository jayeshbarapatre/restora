import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient, type FoodType } from '@prisma/client';
import { seedRbacCatalog } from './seed.js';

interface DemoBranch {
  code: string;
  slug: string;
  name: string;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  phone: string;
  latitude: number;
  longitude: number;
  upiVpa: string | null;
  upiPayeeName: string | null;
  perKmRate: number;
  minimumFee: number;
  maxRadiusKm: number;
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
  code: string;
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
          code: r.code,
          slug: r.slug,
          name: r.name,
          logoUrl: r.logoUrl,
          currency: r.currency,
          timezone: r.timezone,
          status: 'ACTIVE',
        },
      });

      const branchIds: string[] = [];
      for (const b of r.branches) {
        const createdBranch = await prisma.branch.create({
          data: {
            restaurantId: createdRestaurant.id,
            code: b.code,
            slug: b.slug,
            name: b.name,
            addressLine1: b.addressLine1,
            city: b.city,
            state: b.state,
            postalCode: b.postalCode,
            phone: b.phone,
            latitude: b.latitude,
            longitude: b.longitude,
            upiVpa: b.upiVpa,
            upiPayeeName: b.upiPayeeName,
            status: 'ACTIVE',
          },
        });
        branchIds.push(createdBranch.id);

        await prisma.branchDeliveryConfig.create({
          data: {
            restaurantId: createdRestaurant.id,
            branchId: createdBranch.id,
            perKmRate: b.perKmRate,
            minimumFee: b.minimumFee,
            maxRadiusKm: b.maxRadiusKm,
            roundingMode: 'ROUND_UP_KM',
            isActive: true,
          },
        });
      }

      const firstBranchId = branchIds[0] ?? null;
      for (const m of r.menuItems) {
        const createdItem = await prisma.menuItem.create({
          data: {
            restaurantId: createdRestaurant.id,
            branchId: firstBranchId,
            name: m.name,
            categoryName: m.categoryName,
            description: m.description,
            imageUrl: m.imageUrl,
            sellingPrice: m.sellingPrice,
            foodType: m.foodType,
            isActive: true,
          },
        });

        if (branchIds.length > 0) {
          await prisma.branchMenuItem.createMany({
            data: branchIds.map((branchId) => ({
              restaurantId: createdRestaurant.id,
              branchId,
              menuItemId: createdItem.id,
              isAvailable: true,
            })),
            skipDuplicates: true,
          });
        }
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
