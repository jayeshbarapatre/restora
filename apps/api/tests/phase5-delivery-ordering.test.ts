import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../src/common/errors.js';
import {
  calculateDeliveryFee,
  type RoadRoutingProvider,
} from '../src/modules/delivery/delivery.service.js';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { seedRbacCatalog } from '../prisma/seed.js';
import {
  createTestContext,
  resetTestDatabase,
  type TestContext,
} from './helpers/test-harness.js';

describe('Phase 5: Delivery Calculation & Public Online Ordering', () => {
  let ctx: TestContext;
  let restaurantId: string;
  let dhruvBranchId: string;
  let nitinBranchId: string;
  let dadBranchId: string;
  let eggRollItemId: string;
  let cheeseBhurjiItemId: string;
  let dhruvToken: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await seedRbacCatalog(ctx.prisma);

    const passwordHash = await hashPassword('OwnerPass@2026!');
    const dhruvUser = await ctx.prisma.user.create({
      data: {
        email: 'dhruv.p5@prabhu.local',
        phone: '+919999000101',
        passwordHash,
        fullName: 'Dhruv Owner',
        isSuperAdmin: false,
        status: 'ACTIVE',
      },
    });

    const restaurant = await ctx.prisma.restaurant.create({
      data: {
        name: 'Prabhu Egg Center',
        slug: 'prabhu-egg-center',
        code: 'PEC',
        currency: 'INR',
        status: 'ACTIVE',
      },
    });
    restaurantId = restaurant.id;

    const ownerRole = await ctx.prisma.role.findFirstOrThrow({
      where: { code: 'BRANCH_OWNER', restaurantId: null },
    });

    const dhruv = await ctx.prisma.branch.create({
      data: {
        restaurantId,
        name: 'Dhruv Branch',
        slug: 'dhruv-branch',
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
        upiPayeeName: 'Prabhu Egg Center Dhruv',
      },
    });
    dhruvBranchId = dhruv.id;

    const nitin = await ctx.prisma.branch.create({
      data: {
        restaurantId,
        name: 'Nitin Branch',
        slug: 'nitin-branch',
        code: 'PEC-NIT',
        phone: '+919800000002',
        addressLine1: '202 SG Highway',
        city: 'Ahmedabad',
        state: 'Gujarat',
        postalCode: '380054',
        latitude: 23.045,
        longitude: 72.51,
        status: 'ACTIVE',
        isAcceptingOnlineOrders: true,
        upiVpa: 'nitin.pec@upi',
        upiPayeeName: 'Prabhu Egg Center Nitin',
      },
    });
    nitinBranchId = nitin.id;

    const dad = await ctx.prisma.branch.create({
      data: {
        restaurantId,
        name: 'Dad Branch (Inactive)',
        slug: 'dad-branch',
        code: 'PEC-DAD',
        phone: '+919800000003',
        addressLine1: '303 Maninagar',
        city: 'Ahmedabad',
        state: 'Gujarat',
        postalCode: '380008',
        latitude: 22.996,
        longitude: 72.601,
        status: 'INACTIVE',
        isAcceptingOnlineOrders: false,
        upiVpa: 'dad.pec@upi',
        upiPayeeName: 'Prabhu Egg Center Dad',
      },
    });
    dadBranchId = dad.id;

    await ctx.prisma.userBranchAssignment.create({
      data: {
        userId: dhruvUser.id,
        restaurantId,
        branchId: dhruvBranchId,
        roleId: ownerRole.id,
        isOwner: true,
        status: 'ACTIVE',
      },
    });

    await ctx.prisma.branchDeliveryConfig.createMany({
      data: [
        {
          restaurantId,
          branchId: dhruvBranchId,
          perKmRate: 12,
          minimumFee: 40,
          maxRadiusKm: 50,
          roundingMode: 'ROUND_UP_KM',
          isActive: true,
        },
        {
          restaurantId,
          branchId: nitinBranchId,
          perKmRate: 12,
          minimumFee: 40,
          maxRadiusKm: 50,
          roundingMode: 'ROUND_UP_KM',
          isActive: true,
        },
        {
          restaurantId,
          branchId: dadBranchId,
          perKmRate: 12,
          minimumFee: 40,
          maxRadiusKm: 50,
          roundingMode: 'ROUND_UP_KM',
          isActive: true,
        },
      ],
    });

    const item1 = await ctx.prisma.menuItem.create({
      data: {
        restaurantId,
        name: 'Special Egg Roll',
        categoryName: 'Egg Rolls',
        description: 'Double egg masala roll with butter',
        foodType: 'EGG',
        sellingPrice: 120,
        isActive: true,
      },
    });
    eggRollItemId = item1.id;

    const item2 = await ctx.prisma.menuItem.create({
      data: {
        restaurantId,
        name: 'Cheese Egg Bhurji',
        categoryName: 'Bhurji',
        description: 'Rich spiced egg bhurji topped with cheese',
        foodType: 'EGG',
        sellingPrice: 180,
        isActive: true,
      },
    });
    cheeseBhurjiItemId = item2.id;

    const loginRes = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: 'dhruv.p5@prabhu.local',
      password: 'OwnerPass@2026!',
      clientPlatform: 'ADMIN_WEB',
    });
    dhruvToken = loginRes.body.data.accessToken;
  });

  it('calculates delivery fees accurately with minimum ₹40, ₹12/km, round up km, and 50 km cap', () => {
    const rule = {
      perKmRate: 12,
      minimumFee: 40,
      maxRadiusKm: 50,
      roundingMode: 'ROUND_UP_KM' as const,
    };

    expect(calculateDeliveryFee(0, rule)).toMatchObject({
      eligible: true,
      deliveryFeeAmount: 40,
    });
    expect(calculateDeliveryFee(3000, rule)).toMatchObject({
      eligible: true,
      billableKm: 3,
      deliveryFeeAmount: 40,
    });
    expect(calculateDeliveryFee(4200, rule)).toMatchObject({
      eligible: true,
      billableKm: 5,
      deliveryFeeAmount: 60,
    });
    expect(calculateDeliveryFee(50000, rule)).toMatchObject({
      eligible: true,
      billableKm: 50,
      deliveryFeeAmount: 600,
    });
    expect(calculateDeliveryFee(50010, rule).eligible).toBe(false);
  });

  it('excludes inactive branches, selects nearest active branch via road distance, and rejects out-of-range addresses', async () => {
    const routingMock: RoadRoutingProvider = {
      async getRoadDistanceMeters(originLat) {
        // Dhruv branch lat ~ 23.0301 -> 4.2 km (4200 m -> ₹60)
        // Nitin branch lat ~ 23.045 -> 8.1 km (8100 m -> ₹108)
        if (Math.abs(originLat - 23.0301) < 0.005) return 4200;
        if (Math.abs(originLat - 23.045) < 0.005) return 8100;
        throw new Error('Inactive branch should never be queried');
      },
    };
    const app = ctx.createCustomApp(undefined, {
      roadRoutingProvider: routingMock,
    });

    const quoteRes = await request(app)
      .post('/api/v1/public/r/prabhu-egg-center/delivery-quote')
      .send({
        orderType: 'DELIVERY',
        latitude: 23.0225,
        longitude: 72.5714,
      });

    expect(quoteRes.status).toBe(200);
    expect(quoteRes.body.data.eligible).toBe(true);
    expect(quoteRes.body.data.selectedBranch.id).toBe(dhruvBranchId);
    expect(quoteRes.body.data.selectedBranch.deliveryFeeAmount).toBe('60.00');
    expect(quoteRes.body.data.candidates).toHaveLength(2);

    // Out-of-range (> 50 km)
    const farRoutingMock: RoadRoutingProvider = {
      async getRoadDistanceMeters() {
        return 52400; // 52.4 km
      },
    };
    const farApp = ctx.createCustomApp(undefined, {
      roadRoutingProvider: farRoutingMock,
    });

    const farOrderRes = await request(farApp)
      .post('/api/v1/public/r/prabhu-egg-center/orders')
      .send({
        orderType: 'DELIVERY',
        paymentMethod: 'UPI',
        customerName: 'Far Customer',
        customerPhone: '9876543210',
        address: {
          addressLine1: 'Far Highway',
          city: 'Gandhinagar',
          state: 'Gujarat',
          postalCode: '382010',
          latitude: 23.2156,
          longitude: 72.6369,
        },
        items: [{ menuItemId: eggRollItemId, quantity: 1 }],
      });

    expect(farOrderRes.status).toBe(422);
    expect(farOrderRes.body.error.code).toBe('DELIVERY_OUT_OF_RANGE');
  });

  it('returns 503 ROUTING_SERVICE_UNAVAILABLE when OSRM is unreachable (no straight-line fallback)', async () => {
    const brokenOsrm: RoadRoutingProvider = {
      async getRoadDistanceMeters() {
        throw new AppError(
          503,
          'ROUTING_SERVICE_UNAVAILABLE',
          'OSRM down in test'
        );
      },
    };
    const app = ctx.createCustomApp(undefined, {
      roadRoutingProvider: brokenOsrm,
    });

    const res = await request(app)
      .post('/api/v1/public/r/prabhu-egg-center/delivery-quote')
      .send({
        orderType: 'DELIVERY',
        latitude: 23.0225,
        longitude: 72.5714,
      });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ROUTING_SERVICE_UNAVAILABLE');
  });

  it('enforces UPI-only online checkout, idempotency, UTR CUSTOMER_CLAIMED != VERIFIED, and historical fee immutability', async () => {
    const routingMock: RoadRoutingProvider = {
      async getRoadDistanceMeters(originLat) {
        return Math.abs(originLat - 23.0301) < 0.005 ? 4200 : 9500;
      },
    };
    const app = ctx.createCustomApp(undefined, {
      roadRoutingProvider: routingMock,
    });

    // Reject CASH on online order
    const cashRes = await request(app)
      .post('/api/v1/public/r/prabhu-egg-center/orders')
      .send({
        orderType: 'DELIVERY',
        paymentMethod: 'CASH',
        customerName: 'Aarav',
        customerPhone: '9876500001',
        address: {
          addressLine1: '10 Navrangpura',
          city: 'Ahmedabad',
          state: 'Gujarat',
          postalCode: '380009',
          latitude: 23.0225,
          longitude: 72.5714,
        },
        items: [{ menuItemId: eggRollItemId, quantity: 2 }],
      });
    expect(cashRes.status).toBe(400);

    // Place valid UPI order with idempotency key
    const idemKey = 'test-idem-key-001';
    const orderPayload = {
      orderType: 'DELIVERY',
      paymentMethod: 'UPI',
      customerName: 'Aarav Patel',
      customerPhone: '9876500001',
      address: {
        addressLine1: '10 Navrangpura',
        city: 'Ahmedabad',
        state: 'Gujarat',
        postalCode: '380009',
        latitude: 23.0225,
        longitude: 72.5714,
      },
      items: [
        { menuItemId: eggRollItemId, quantity: 2 },
        { menuItemId: cheeseBhurjiItemId, quantity: 1 },
      ],
    };

    const createRes = await request(app)
      .post('/api/v1/public/r/prabhu-egg-center/orders')
      .set('X-Idempotency-Key', idemKey)
      .send(orderPayload);

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.branchId).toBe(dhruvBranchId);
    expect(createRes.body.data.subtotalAmount).toBe('420.00'); // 2*120 + 180
    expect(createRes.body.data.deliveryFeeAmount).toBe('60.00'); // ceil(4.2)*12
    expect(createRes.body.data.totalAmount).toBe('480.00');
    expect(createRes.body.data.paymentStatus).toBe('PENDING');
    expect(createRes.body.data.upiPayment.intentUri).toContain('pa=dhruv.pec%40upi');
    expect(createRes.body.data.upiPayment.intentUri).toContain('am=480.00');

    const trackingToken = createRes.body.data.trackingToken;
    const orderId = createRes.body.data.orderId;

    // Retry with same idempotency key returns identical order without duplicating
    const retryRes = await request(app)
      .post('/api/v1/public/r/prabhu-egg-center/orders')
      .set('X-Idempotency-Key', idemKey)
      .send(orderPayload);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.orderId).toBe(orderId);

    // Submit UTR claim -> CUSTOMER_CLAIMED, NOT VERIFIED
    const claimRes = await request(app)
      .post(`/api/v1/public/r/prabhu-egg-center/orders/${trackingToken}/upi-claim`)
      .send({ utrReference: 'UTR412345678901' });
    expect(claimRes.status).toBe(200);
    expect(claimRes.body.data.paymentStatus).toBe('CUSTOMER_CLAIMED');

    // Update branch delivery rule afterwards -> previous order fee remains 60.00
    const updateRuleRes = await request(app)
      .put(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/delivery-config`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ perKmRate: 25, minimumFee: 90 });
    expect(updateRuleRes.status).toBe(200);

    const trackRes = await request(app).get(
      `/api/v1/public/r/prabhu-egg-center/orders/${trackingToken}`
    );
    expect(trackRes.status).toBe(200);
    expect(trackRes.body.data.deliveryFeeAmount).toBe('60.00');
    expect(trackRes.body.data.totalAmount).toBe('480.00');
    expect(trackRes.body.data.paymentStatus).toBe('CUSTOMER_CLAIMED');
    expect(trackRes.body.data.latestUtrClaim).toBe('UTR412345678901');
  });
});
