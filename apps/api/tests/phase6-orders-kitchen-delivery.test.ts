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

describe('Phase 6: Order Processing, UPI Verification, Kitchen & Delivery Dispatch', () => {
  let ctx: TestContext;
  let restaurantId: string;
  let dhruvBranchId: string;
  let nitinBranchId: string;
  let eggRollItemId: string;
  let dhruvOwnerToken: string;
  let dhruvKitchenUserId: string;
  let dhruvKitchenToken: string;
  let nitinKitchenToken: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await seedRbacCatalog(ctx.prisma);

    const passwordHash = await hashPassword('Phase6Strong@2026!');
    const [dhruvOwner, dhruvKitchen, nitinKitchen] = await Promise.all([
      ctx.prisma.user.create({
        data: {
          email: 'dhruv.p6@prabhu.local',
          phone: '+919900000101',
          passwordHash,
          fullName: 'Dhruv Owner',
          status: 'ACTIVE',
        },
      }),
      ctx.prisma.user.create({
        data: {
          email: 'kitchen.dhruv@prabhu.local',
          phone: '+919900000102',
          passwordHash,
          fullName: 'Ramesh Kitchen',
          status: 'ACTIVE',
        },
      }),
      ctx.prisma.user.create({
        data: {
          email: 'kitchen.nitin@prabhu.local',
          phone: '+919900000103',
          passwordHash,
          fullName: 'Suresh Nitin Kitchen',
          status: 'ACTIVE',
        },
      }),
    ]);
    dhruvKitchenUserId = dhruvKitchen.id;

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

    const [ownerRole, kitchenRole] = await Promise.all([
      ctx.prisma.role.findFirstOrThrow({
        where: { code: 'BRANCH_OWNER', restaurantId: null },
      }),
      ctx.prisma.role.findFirstOrThrow({
        where: { code: 'KITCHEN_STAFF', restaurantId: null },
      }),
    ]);

    const dhruv = await ctx.prisma.branch.create({
      data: {
        restaurantId,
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
        upiPayeeName: 'Prabhu Egg Center Dhruv',
      },
    });
    dhruvBranchId = dhruv.id;

    const nitin = await ctx.prisma.branch.create({
      data: {
        restaurantId,
        name: 'Nitin',
        slug: 'nitin',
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

    await ctx.prisma.userBranchAssignment.createMany({
      data: [
        {
          userId: dhruvOwner.id,
          restaurantId,
          branchId: dhruvBranchId,
          roleId: ownerRole.id,
          isOwner: true,
          status: 'ACTIVE',
        },
        {
          userId: dhruvKitchen.id,
          restaurantId,
          branchId: dhruvBranchId,
          roleId: kitchenRole.id,
          isOwner: false,
          status: 'ACTIVE',
        },
        {
          userId: nitinKitchen.id,
          restaurantId,
          branchId: nitinBranchId,
          roleId: kitchenRole.id,
          isOwner: false,
          status: 'ACTIVE',
        },
      ],
    });

    await ctx.prisma.branchDeliveryConfig.create({
      data: {
        restaurantId,
        branchId: dhruvBranchId,
        perKmRate: 12,
        minimumFee: 40,
        maxRadiusKm: 50,
        roundingMode: 'ROUND_UP_KM',
        isActive: true,
      },
    });

    const item = await ctx.prisma.menuItem.create({
      data: {
        restaurantId,
        name: 'Special Egg Roll',
        categoryName: 'Egg Rolls',
        foodType: 'EGG',
        sellingPrice: 150,
        isActive: true,
      },
    });
    eggRollItemId = item.id;

    const login = async (email: string) => {
      const r = await request(ctx.app).post('/api/v1/auth/login').send({
        identifier: email,
        password: 'Phase6Strong@2026!',
        clientPlatform: 'ADMIN_WEB',
      });
      return r.body.data.accessToken as string;
    };

    [dhruvOwnerToken, dhruvKitchenToken, nitinKitchenToken] = await Promise.all([
      login('dhruv.p6@prabhu.local'),
      login('kitchen.dhruv@prabhu.local'),
      login('kitchen.nitin@prabhu.local'),
    ]);
  });

  it('runs complete order lifecycle: checkout -> UTR claim -> manual verify -> kitchen -> Porter dispatch -> completed + audit trail', async () => {
    const routingMock: RoadRoutingProvider = {
      async getRoadDistanceMeters() {
        return 4200; // ₹60 delivery
      },
    };
    const app = ctx.createCustomApp(undefined, { roadRoutingProvider: routingMock });

    // 1. Customer places UPI order
    const createRes = await request(app)
      .post('/api/v1/public/r/prabhu-egg-center/orders')
      .send({
        orderType: 'DELIVERY',
        paymentMethod: 'UPI',
        customerName: 'Kiran Shah',
        customerPhone: '9876543210',
        notes: 'Less spicy, extra butter',
        address: {
          addressLine1: '24 CG Road',
          city: 'Ahmedabad',
          state: 'Gujarat',
          postalCode: '380009',
          latitude: 23.0225,
          longitude: 72.5714,
        },
        items: [{ menuItemId: eggRollItemId, quantity: 2 }],
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.upiPayment.appLinks.gpay).toContain('tez://upi/pay?');
    expect(createRes.body.data.upiPayment.appLinks.phonepe).toContain('phonepe://pay?');
    expect(createRes.body.data.upiPayment.appLinks.paytm).toContain('paytmmp://pay?');
    const { orderId, trackingToken } = createRes.body.data;

    // 2. Customer submits UTR -> CUSTOMER_CLAIMED (not VERIFIED)
    const claimRes = await request(app)
      .post(`/api/v1/public/r/prabhu-egg-center/orders/${trackingToken}/upi-claim`)
      .send({ utrReference: 'UTR600112233445' });
    expect(claimRes.status).toBe(200);
    expect(claimRes.body.data.paymentStatus).toBe('CUSTOMER_CLAIMED');

    // 3. Owner manually verifies UPI payment
    const verifyRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/orders/${orderId}/payment-verify`)
      .set('Authorization', `Bearer ${dhruvOwnerToken}`)
      .send({ decision: 'VERIFIED', utrNumber: 'UTR600112233445' });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.paymentStatus).toBe('VERIFIED');

    // 4. Owner accepts order -> ACCEPTED
    const acceptRes = await request(app)
      .patch(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${dhruvOwnerToken}`)
      .send({ toStatus: 'ACCEPTED' });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.status).toBe('ACCEPTED');

    // 5. Kitchen views own branch queue and progresses ACCEPTED -> PREPARING -> READY
    const kitchenQueue = await request(app)
      .get(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/kitchen/orders`)
      .set('Authorization', `Bearer ${dhruvKitchenToken}`);
    expect(kitchenQueue.status).toBe(200);
    expect(kitchenQueue.body.data).toHaveLength(1);
    expect(kitchenQueue.body.data[0].specialInstructions).toBe('Less spicy, extra butter');

    const prepRes = await request(app)
      .patch(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${dhruvKitchenToken}`)
      .send({ toStatus: 'PREPARING' });
    expect(prepRes.status).toBe(200);

    const readyRes = await request(app)
      .patch(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${dhruvKitchenToken}`)
      .send({ toStatus: 'READY' });
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.data.status).toBe('READY');

    // 6. Staff manually dispatches via Porter -> DISPATCHED
    const dispatchRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/orders/${orderId}/dispatch`)
      .set('Authorization', `Bearer ${dhruvOwnerToken}`)
      .send({
        deliveryPartner: 'PORTER',
        bookingReference: 'PORTER-778899',
        riderName: 'Vikram Rider',
        riderPhone: '9898989898',
      });
    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.data.status).toBe('DISPATCHED');
    expect(dispatchRes.body.data.deliveryDispatch.bookingReference).toBe('PORTER-778899');

    // 7. Staff completes order -> COMPLETED
    const completeRes = await request(app)
      .patch(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${dhruvOwnerToken}`)
      .send({ toStatus: 'COMPLETED' });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.status).toBe('COMPLETED');
    expect(completeRes.body.data.statusHistory).toHaveLength(6);

    // 8. Verify notifications and audit logs were created
    const [notifsCount, auditsCount] = await Promise.all([
      ctx.prisma.notification.count({
        where: { userId: dhruvKitchenUserId, branchId: dhruvBranchId },
      }),
      ctx.prisma.auditLog.count({
        where: { restaurantId, branchId: dhruvBranchId, entityId: orderId },
      }),
    ]);
    expect(notifsCount).toBeGreaterThanOrEqual(6);
    expect(auditsCount).toBeGreaterThanOrEqual(6);
  });

  it('blocks unauthorized payment verification, cross-branch kitchen access, and invalid status transitions', async () => {
    const routingMock: RoadRoutingProvider = {
      async getRoadDistanceMeters() {
        return 3000;
      },
    };
    const app = ctx.createCustomApp(undefined, { roadRoutingProvider: routingMock });

    const createRes = await request(app)
      .post('/api/v1/public/r/prabhu-egg-center/orders')
      .send({
        orderType: 'PICKUP',
        paymentMethod: 'UPI',
        branchId: dhruvBranchId,
        customerName: 'Meera',
        customerPhone: '9876500099',
        items: [{ menuItemId: eggRollItemId, quantity: 1 }],
      });
    const { orderId } = createRes.body.data;

    // Kitchen staff cannot verify UPI payments -> 403
    const unauthVerify = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/orders/${orderId}/payment-verify`)
      .set('Authorization', `Bearer ${dhruvKitchenToken}`)
      .send({ decision: 'VERIFIED' });
    expect(unauthVerify.status).toBe(403);

    // Nitin branch kitchen staff cannot see or touch Dhruv branch orders -> 403
    const crossBranchKitchen = await request(app)
      .get(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/kitchen/orders`)
      .set('Authorization', `Bearer ${nitinKitchenToken}`);
    expect(crossBranchKitchen.status).toBe(403);

    // Cannot skip NEW -> DISPATCHED -> 409
    const skipRes = await request(app)
      .patch(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${dhruvOwnerToken}`)
      .send({ toStatus: 'DISPATCHED' });
    expect(skipRes.status).toBe(409);

    // Owner rejecting UPI payment marks paymentStatus FAILED
    const rejectRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/orders/${orderId}/payment-verify`)
      .set('Authorization', `Bearer ${dhruvOwnerToken}`)
      .send({ decision: 'REJECTED', reason: 'No credit received in bank' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.paymentStatus).toBe('FAILED');
  });

  it('supports advance order scheduling, reminder processing, and auditable corrections', async () => {
    const app = ctx.createCustomApp();
    // 30 minutes in the future -> reminder is immediately due (scheduledFor - 60m <= now)
    const scheduledFor = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const createRes = await request(app)
      .post('/api/v1/public/r/prabhu-egg-center/orders')
      .send({
        orderType: 'PICKUP',
        paymentMethod: 'UPI',
        branchId: dhruvBranchId,
        customerName: 'Advance Guest',
        customerPhone: '9876511122',
        scheduledFor,
        items: [{ menuItemId: eggRollItemId, quantity: 3 }],
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.isAdvanceOrder).toBe(true);
    const { orderId } = createRes.body.data;

    // Process due reminders -> 1 notification sent
    const processRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/advance-orders/process-reminders`)
      .set('Authorization', `Bearer ${dhruvOwnerToken}`)
      .send({});
    expect(processRes.status).toBe(200);
    expect(processRes.body.data.processedCount).toBe(1);

    // Record auditable refund correction
    const corrRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/orders/${orderId}/corrections`)
      .set('Authorization', `Bearer ${dhruvOwnerToken}`)
      .send({
        correctionType: 'REFUND',
        amount: 50,
        reason: 'Partial refund for missing extra butter add-on',
      });
    expect(corrRes.status).toBe(201);
    expect(corrRes.body.data.correctionType).toBe('REFUND');
    expect(corrRes.body.data.amount).toBe('50.00');
  });
});
