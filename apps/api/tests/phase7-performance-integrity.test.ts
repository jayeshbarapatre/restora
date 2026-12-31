import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedRbacCatalog } from '../prisma/seed.js';
import { hashPassword } from '../src/modules/auth/password.service.js';
import type { RoadRoutingProvider } from '../src/modules/delivery/delivery.service.js';
import {
  createTestContext,
  resetTestDatabase,
  type TestContext,
} from './helpers/test-harness.js';

describe('Phase 7: Concurrency, Data Integrity & Multi-Tenant Performance', () => {
  let ctx: TestContext;
  let restaurantAId: string;
  let branchA1Id: string;
  let itemAId: string;
  let ownerAToken: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await seedRbacCatalog(ctx.prisma);

    const passwordHash = await hashPassword('Phase7Strong@2026!');
    const ownerA = await ctx.prisma.user.create({
      data: {
        email: 'owner.p7@prabhu.local',
        phone: '+919911000101',
        passwordHash,
        fullName: 'Owner P7',
        status: 'ACTIVE',
      },
    });

    const [restA, restB] = await Promise.all([
      ctx.prisma.restaurant.create({
        data: {
          name: 'Prabhu Egg Center',
          slug: 'prabhu-egg-center',
          code: 'PEC',
          currency: 'INR',
          status: 'ACTIVE',
        },
      }),
      ctx.prisma.restaurant.create({
        data: {
          name: 'Second Tenant Bistro',
          slug: 'second-tenant-bistro',
          code: 'STB',
          currency: 'INR',
          status: 'ACTIVE',
        },
      }),
    ]);
    restaurantAId = restA.id;

    const ownerRole = await ctx.prisma.role.findFirstOrThrow({
      where: { code: 'BRANCH_OWNER', restaurantId: null },
    });

    const [branchA1] = await Promise.all([
      ctx.prisma.branch.create({
        data: {
          restaurantId: restA.id,
          name: 'Dhruv',
          slug: 'dhruv',
          code: 'PEC-DHR',
          phone: '+919800000001',
          addressLine1: '101 CG Road',
          city: 'Ahmedabad',
          state: 'Gujarat',
          postalCode: '380009',
          latitude: 23.0301,
          longitude: 72.5601,
          status: 'ACTIVE',
          isAcceptingOnlineOrders: true,
          upiVpa: 'dhruv.pec@upi',
          upiPayeeName: 'Prabhu Egg Center',
        },
      }),
      ctx.prisma.branch.create({
        data: {
          restaurantId: restB.id,
          name: 'Bistro Main',
          slug: 'bistro-main',
          code: 'STB-MAIN',
          phone: '+919800000009',
          addressLine1: '99 Park St',
          city: 'Surat',
          state: 'Gujarat',
          postalCode: '395001',
          latitude: 21.1702,
          longitude: 72.8311,
          status: 'ACTIVE',
          isAcceptingOnlineOrders: true,
          upiVpa: 'bistro@upi',
          upiPayeeName: 'Second Tenant Bistro',
        },
      }),
    ]);
    branchA1Id = branchA1.id;

    await ctx.prisma.userBranchAssignment.create({
      data: {
        userId: ownerA.id,
        restaurantId: restA.id,
        branchId: branchA1.id,
        roleId: ownerRole.id,
        isOwner: true,
        status: 'ACTIVE',
      },
    });

    await ctx.prisma.branchDeliveryConfig.create({
      data: {
        restaurantId: restA.id,
        branchId: branchA1.id,
        perKmRate: 12,
        minimumFee: 40,
        maxRadiusKm: 50,
        roundingMode: 'ROUND_UP_KM',
        isActive: true,
      },
    });

    const item = await ctx.prisma.menuItem.create({
      data: {
        restaurantId: restA.id,
        name: 'Special Egg Roll',
        categoryName: 'Egg Rolls',
        foodType: 'EGG',
        sellingPrice: 120,
        isActive: true,
      },
    });
    itemAId = item.id;

    const loginRes = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: 'owner.p7@prabhu.local',
      password: 'Phase7Strong@2026!',
      clientPlatform: 'ADMIN_WEB',
    });
    ownerAToken = loginRes.body.data.accessToken;
  });

  it('prevents duplicate orders and duplicate payment transactions under concurrent identical X-Idempotency-Key retries', async () => {
    const routingMock: RoadRoutingProvider = {
      async getRoadDistanceMeters() {
        return 4200;
      },
    };
    const app = ctx.createCustomApp(undefined, { roadRoutingProvider: routingMock });

    const payload = {
      orderType: 'DELIVERY',
      paymentMethod: 'UPI',
      customerName: 'Concurrent Buyer',
      customerPhone: '9876543210',
      address: {
        addressLine1: '10 Navrangpura',
        city: 'Ahmedabad',
        state: 'Gujarat',
        postalCode: '380009',
        latitude: 23.0225,
        longitude: 72.5714,
      },
      items: [{ menuItemId: itemAId, quantity: 2 }],
    };

    const responses = await Promise.all(
      Array.from({ length: 4 }).map(() =>
        request(app)
          .post('/api/v1/public/r/prabhu-egg-center/orders')
          .set('X-Idempotency-Key', 'concurrent-idem-001')
          .send(payload)
      )
    );

    const okCount = responses.filter((r) => r.status === 200 || r.status === 201).length;
    expect(okCount).toBeGreaterThanOrEqual(1);

    const [ordersCount, txCount] = await Promise.all([
      ctx.prisma.order.count({ where: { restaurantId: restaurantAId } }),
      ctx.prisma.paymentTransaction.count({ where: { restaurantId: restaurantAId } }),
    ]);
    expect(ordersCount).toBe(1);
    expect(txCount).toBe(1);
  });

  it('handles large order history (60 orders) and 20 concurrent requests within performance budget', async () => {
    const app = ctx.createCustomApp();

    // Seed 60 orders directly in DB
    await ctx.prisma.order.createMany({
      data: Array.from({ length: 60 }).map((_, idx) => ({
        restaurantId: restaurantAId,
        branchId: branchA1Id,
        orderNumber: `PEC-PERF-${String(idx + 1).padStart(4, '0')}`,
        trackingToken: `perf-token-${idx + 1}-${Date.now()}`,
        orderChannel: 'ONLINE',
        orderType: 'PICKUP',
        status: 'NEW',
        paymentMethod: 'UPI',
        paymentStatus: 'PENDING',
        customerNameSnapshot: `Customer ${idx + 1}`,
        customerPhoneSnapshot: '9876543210',
        subtotalAmount: 240,
        deliveryFeeAmount: 0,
        totalAmount: 240,
      })),
    });

    const startedAt = Date.now();
    const batch = await Promise.all(
      Array.from({ length: 20 }).map((_, idx) =>
        idx % 2 === 0
          ? request(app)
              .get(`/api/v1/restaurants/${restaurantAId}/branches/${branchA1Id}/orders?page=1&limit=25`)
              .set('Authorization', `Bearer ${ownerAToken}`)
          : request(app).get('/api/v1/public/r/prabhu-egg-center/menu')
      )
    );
    const elapsedMs = Date.now() - startedAt;

    for (const res of batch) {
      expect(res.status).toBe(200);
    }
    expect(elapsedMs).toBeLessThan(3000);
  });
});
