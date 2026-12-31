import type { OrderPaymentStatus, OrderStatus } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { localDateString } from '../src/modules/operations/online-revenue.service.js';
import { createTestContext, type TestContext } from './helpers/test-harness.js';

const PASSWORD = 'Branch@Revenue2026!';
const TZ = 'Asia/Kolkata';

describe('Online revenue, pending orders, monthly target and pickup completion', () => {
  let ctx: TestContext;
  let app: TestContext['app'];
  let restaurantId: string;
  let menuItemId: string;
  let seq = 0;
  const branchIds: Record<string, string> = {};
  const tokens: Record<string, string> = {};

  const call = (method: 'get' | 'post' | 'put' | 'patch', who: string, path: string, branch = 'dhruv') =>
    request(app)
      [method](`/api/v1/restaurants/${restaurantId}/branches/${branchIds[branch]}${path}`)
      .set('Authorization', `Bearer ${tokens[who]}`);
  const dashboard = async (who = 'dhruv', branch = 'dhruv') =>
    (await call('get', who, '/dashboard-metrics', branch).expect(200)).body.data;
  const report = async (startDate: string, endDate = startDate) =>
    (
      await call(
        'get',
        'dhruv',
        `/financial-reports?period=CUSTOM&startDate=${startDate}&endDate=${endDate}`
      ).expect(200)
    ).body.data;

  const addOrder = async (o: {
    total: number;
    status?: OrderStatus;
    paymentStatus?: OrderPaymentStatus;
    completedAt?: string;
    verifiedAt?: string;
    branch?: string;
    orderType?: 'DELIVERY' | 'PICKUP';
  }) => {
    seq += 1;
    const branchId = branchIds[o.branch ?? 'dhruv']!;
    const status = o.status ?? 'COMPLETED';
    return ctx.prisma.order.create({
      data: {
        restaurantId,
        branchId,
        orderNumber: `T-${seq}`,
        trackingToken: `track-${seq}`,
        customerNameSnapshot: 'Test',
        customerPhoneSnapshot: '9876500000',
        orderChannel: 'ONLINE',
        orderType: o.orderType ?? 'PICKUP',
        status,
        paymentMethod: 'UPI',
        paymentStatus: o.paymentStatus ?? 'VERIFIED',
        subtotalAmount: o.total,
        totalAmount: o.total,
        statusHistory:
          status === 'COMPLETED'
            ? {
                create: {
                  toStatus: 'COMPLETED',
                  changedAt: o.completedAt ?? new Date(),
                  restaurant: { connect: { id: restaurantId } },
                  branch: { connect: { id: branchId } },
                },
              }
            : undefined,
        payments: {
          create: {
            method: 'UPI',
            amount: o.total,
            status: (o.paymentStatus ?? 'VERIFIED') === 'VERIFIED' ? 'VERIFIED' : 'INITIATED',
            verifiedAt:
              (o.paymentStatus ?? 'VERIFIED') === 'VERIFIED' ? (o.verifiedAt ?? new Date()) : null,
            restaurant: { connect: { id: restaurantId } },
            branch: { connect: { id: branchId } },
          },
        },
      } as never,
    });
  };
  const addRefund = (orderId: string, amount: number, createdAt = new Date().toISOString()) =>
    ctx.prisma.orderCorrection.create({
      data: {
        restaurantId,
        branchId: branchIds.dhruv!,
        orderId,
        correctionType: 'REFUND',
        amount,
        reason: 'Test refund',
        createdAt,
      },
    });

  beforeAll(async () => {
    ctx = await createTestContext();
    app = ctx.app;
    const passwordHash = await hashPassword(PASSWORD);
    const roles = new Map(
      (await ctx.prisma.role.findMany({ where: { restaurantId: null } })).map((r) => [r.code, r.id])
    );
    restaurantId = (
      await ctx.prisma.restaurant.create({ data: { name: 'PEC', slug: 'pec', code: 'PEC' } })
    ).id;
    menuItemId = (
      await ctx.prisma.menuItem.create({
        data: { restaurantId, name: 'Egg Roll', categoryName: 'Rolls', sellingPrice: 100 },
      })
    ).id;
    for (const name of ['dhruv', 'nitin']) {
      branchIds[name] = (
        await ctx.prisma.branch.create({
          data: {
            restaurantId, name, slug: name, code: name.toUpperCase(), addressLine1: '1 Road',
            city: 'Ahmedabad', state: 'Gujarat', postalCode: '380001', latitude: 23, longitude: 72,
            phone: '9000000000', upiVpa: `${name}@test`,
          },
        })
      ).id;
    }
    for (const [who, branch, role] of [
      ['dhruv', 'dhruv', 'BRANCH_OWNER'],
      ['nitin', 'nitin', 'BRANCH_OWNER'],
      ['accountant', 'dhruv', 'BRANCH_ACCOUNTANT'],
      ['manager', 'dhruv', 'BRANCH_MANAGER'],
      ['cashier', 'dhruv', 'CASHIER'],
      ['super', null, null],
    ] as const) {
      const user = await ctx.prisma.user.create({
        data: { fullName: who, email: `${who}@rev.local`, passwordHash, isSuperAdmin: who === 'super' },
      });
      if (branch) {
        await ctx.prisma.userBranchAssignment.create({
          data: {
            userId: user.id, restaurantId, branchId: branchIds[branch]!, roleId: roles.get(role)!,
            isOwner: role === 'BRANCH_OWNER',
          },
        });
      }
      tokens[who] = (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ identifier: `${who}@rev.local`, password: PASSWORD, clientPlatform: 'ADMIN_WEB' })
          .expect(200)
      ).body.data.accessToken;
    }
  });

  beforeEach(async () => {
    await ctx.prisma.order.deleteMany();
    await ctx.prisma.manualSaleEntry.deleteMany();
    await ctx.prisma.branchSalesTarget.deleteMany();
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  it('a pickup order goes NEW to collected without a delivery booking, then counts as revenue', async () => {
    const placed = await request(app)
      .post('/api/v1/public/r/pec/orders')
      .send({
        orderType: 'PICKUP', paymentMethod: 'UPI', branchId: branchIds.dhruv,
        customerName: 'Asha', customerPhone: '9876500001', items: [{ menuItemId, quantity: 2 }],
      })
      .expect(201);
    const { id } = await ctx.prisma.order.findFirstOrThrow({
      where: { trackingToken: placed.body.data.trackingToken },
    });
    const move = (toStatus: string) => call('patch', 'dhruv', `/orders/${id}/status`).send({ toStatus });

    expect(await dashboard()).toMatchObject({ pendingOrdersCount: 1, ordersCount: 0, salesToday: '0.00' });
    await move('COMPLETED').expect(409);
    await move('ACCEPTED').expect(200);
    await move('PREPARING').expect(200);
    await move('COMPLETED').expect(409);
    await move('READY').expect(200);

    await move('DISPATCHED').expect(409);
    await call('post', 'dhruv', `/orders/${id}/dispatch`)
      .send({ deliveryPartner: 'SELF', bookingReference: 'FAKE-1' })
      .expect(409);
    await move('COMPLETED').expect(200);

    // Collected but payment not checked: not revenue yet, and the dashboard says so
    expect(await dashboard()).toMatchObject({
      pendingOrdersCount: 0, onlineCompletedTodayCount: 1, completedAwaitingPaymentCount: 1,
      ordersCount: 1, salesToday: '0.00',
    });
    await call('post', 'dhruv', `/orders/${id}/payment-verify`).send({ decision: 'VERIFIED' }).expect(200);
    expect(await dashboard()).toMatchObject({ completedAwaitingPaymentCount: 0, salesToday: '200.00' });
  });

  it('delivery orders still need a dispatch before completion', async () => {
    const order = await addOrder({ total: 100, status: 'READY', orderType: 'DELIVERY' });
    await call('patch', 'dhruv', `/orders/${order.id}/status`).send({ toStatus: 'COMPLETED' }).expect(409);
    await call('post', 'dhruv', `/orders/${order.id}/dispatch`)
      .send({ deliveryPartner: 'PORTER', bookingReference: 'TRIP-1' })
      .expect(200);
    await call('patch', 'dhruv', `/orders/${order.id}/status`).send({ toStatus: 'COMPLETED' }).expect(200);
  });

  it('adds only completed and verified online orders of this branch to counter sales', async () => {
    const today = localDateString(TZ);
    await call('post', 'dhruv', '/sales')
      .send({ saleDate: today, channel: 'DINE_IN', paymentMethod: 'CASH', grossAmount: 500, orderCount: 3 })
      .expect(201);
    await addOrder({ total: 230 });
    await addOrder({ total: 1000, status: 'READY' });
    await addOrder({ total: 2000, paymentStatus: 'CUSTOMER_CLAIMED' });
    await addOrder({ total: 4000, paymentStatus: 'FAILED' });
    await addOrder({ total: 8000, branch: 'nitin' });

    expect(await report(today)).toMatchObject({
      counterRevenue: '500.00', onlineRevenue: '230.00', revenue: '730.00', netRevenue: '730.00', netProfit: '730.00',
    });
    expect(await dashboard()).toMatchObject({
      salesToday: '730.00', ordersCount: 6, onlineCompletedTodayCount: 3,
      pendingOrdersCount: 1, completedAwaitingPaymentCount: 2,
    });
    expect((await dashboard('nitin', 'nitin')).salesToday).toBe('8000.00');
  });

  it('uses the restaurant day, on the later of completion and verification', async () => {
    // 20:00 UTC on 9 March is 01:30 on 10 March in India
    await addOrder({ total: 100, completedAt: '2026-03-09T20:00:00Z', verifiedAt: '2026-03-09T10:00:00Z' });
    // Completed on the 9th, payment verified on the 11th
    await addOrder({ total: 40, completedAt: '2026-03-09T10:00:00Z', verifiedAt: '2026-03-11T10:00:00Z' });

    expect((await report('2026-03-09')).onlineRevenue).toBe('0.00');
    expect((await report('2026-03-10')).onlineRevenue).toBe('100.00');
    expect((await report('2026-03-11')).onlineRevenue).toBe('40.00');
    expect((await report('2026-03-01', '2026-03-31')).onlineRevenue).toBe('140.00');
  });

  it('subtracts refunds on the day they are made and never more than the order', async () => {
    const at = '2026-03-10T10:00:00Z';
    const order = await addOrder({ total: 100, completedAt: at, verifiedAt: at });
    await addRefund(order.id, 30, '2026-03-12T10:00:00Z');
    await addRefund(order.id, 500, '2026-03-13T10:00:00Z');
    const unpaid = await addOrder({ total: 900, completedAt: at, paymentStatus: 'PENDING' });
    await addRefund(unpaid.id, 900, '2026-03-12T10:00:00Z');

    expect(await report('2026-03-10')).toMatchObject({ refunds: '0.00', netRevenue: '100.00' });
    expect(await report('2026-03-12')).toMatchObject({ refunds: '30.00', netRevenue: '-30.00' });
    expect(await report('2026-03-13')).toMatchObject({ refunds: '70.00' });
    expect(await report('2026-03-01', '2026-03-31')).toMatchObject({ refunds: '100.00', netRevenue: '0.00' });
  });

  it('sets, changes and measures the monthly target for one branch', async () => {
    const month = localDateString(TZ).slice(0, 7);
    await addOrder({ total: 250 });
    expect((await dashboard()).monthlyTarget).toMatchObject({
      month, targetAmount: null, achievedAmount: '250.00', remainingAmount: null,
    });

    await call('put', 'dhruv', '/sales-target').send({ month, targetAmount: 5000 }).expect(200);
    await call('put', 'accountant', '/sales-target').send({ month, targetAmount: 1000.5 }).expect(200);
    const { monthlyTarget } = await dashboard();
    expect(monthlyTarget).toMatchObject({ targetAmount: '1000.50', remainingAmount: '750.50' });
    expect(monthlyTarget.daysLeft).toBeGreaterThanOrEqual(1);
    expect(await ctx.prisma.branchSalesTarget.count()).toBe(1);
    expect((await dashboard('nitin', 'nitin')).monthlyTarget.targetAmount).toBeNull();

    await call('put', 'dhruv', '/sales-target').send({ month, targetAmount: 100 }).expect(200);
    expect((await dashboard()).monthlyTarget.remainingAmount).toBe('0.00');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'SALES_TARGET_SET' } })).toBe(3);
  });

  it('protects the target: other owners, non-financial staff, Super Admin and bad values', async () => {
    const month = localDateString(TZ).slice(0, 7);
    for (const who of ['nitin', 'manager', 'cashier', 'super']) {
      await call('put', who, '/sales-target').send({ month, targetAmount: 1 }).expect(403);
    }
    for (const body of [
      { month, targetAmount: 0 },
      { month, targetAmount: -5 },
      { month, targetAmount: 10.555 },
      { month: '2026-13', targetAmount: 10 },
      { month: `${month}-01`, targetAmount: 10 },
    ]) {
      await call('put', 'dhruv', '/sales-target').send(body).expect(400);
    }
    expect(await ctx.prisma.branchSalesTarget.count()).toBe(0);

    // The manager sees order counts but no money
    expect(await dashboard('manager')).toMatchObject({
      financialAccess: false, salesToday: null, monthlyTarget: null, pendingOrdersCount: 0,
    });
  });
});
