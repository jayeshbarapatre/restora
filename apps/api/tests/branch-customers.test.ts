import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RoadRoutingProvider } from '../src/modules/delivery/delivery.service.js';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { createTestContext, type TestContext } from './helpers/test-harness.js';

const PASSWORD = 'Branch@Customers2026!';
const PHONE = '9876500001';
const BRANCHES = ['dhruv', 'nitin', 'dad'] as const;
type BranchKey = (typeof BRANCHES)[number];

/** Each branch sits at its own latitude; the branch nearest the customer's latitude wins. */
const LATITUDE: Record<BranchKey, number> = { dhruv: 23.0, nitin: 24.0, dad: 25.0 };
const routing: RoadRoutingProvider = {
  getRoadDistanceMeters: async (fromLat, _fromLon, toLat) =>
    1000 + Math.round(Math.abs(fromLat - toLat) * 100_000),
};

describe('Stage 1: customers belong to one branch', () => {
  let ctx: TestContext;
  let app: TestContext['app'];
  let restaurantId: string;
  let menuItemId: string;
  const branchIds = {} as Record<BranchKey, string>;
  const tokens: Record<string, string> = {};

  const login = async (email: string) =>
    (
      await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: email, password: PASSWORD, clientPlatform: 'ADMIN_WEB' })
        .expect(200)
    ).body.data.accessToken as string;

  const list = (who: string, branch: BranchKey, query = '') =>
    request(app)
      .get(`/api/v1/restaurants/${restaurantId}/branches/${branchIds[branch]}/customers${query}`)
      .set('Authorization', `Bearer ${tokens[who]}`);

  const order = (body: Record<string, unknown>) =>
    request(app)
      .post('/api/v1/public/r/pec/orders')
      .send({
        paymentMethod: 'UPI',
        customerPhone: PHONE,
        items: [{ menuItemId, quantity: 1 }],
        ...body,
      });
  const deliver = (customerName: string, near: BranchKey, addressLine1: string) =>
    order({
      orderType: 'DELIVERY',
      customerName,
      address: {
        addressLine1,
        city: 'Ahmedabad',
        state: 'Gujarat',
        postalCode: '380001',
        latitude: LATITUDE[near] + 0.01,
        longitude: 72.5,
      },
    });

  beforeAll(async () => {
    ctx = await createTestContext();
    app = ctx.createCustomApp(undefined, { roadRoutingProvider: routing });
    const passwordHash = await hashPassword(PASSWORD);
    const roles = new Map(
      (await ctx.prisma.role.findMany({ where: { restaurantId: null } })).map((r) => [r.code, r.id])
    );

    const restaurant = await ctx.prisma.restaurant.create({
      data: { name: 'Prabhu Egg Center', slug: 'pec', code: 'PEC' },
    });
    restaurantId = restaurant.id;
    menuItemId = (
      await ctx.prisma.menuItem.create({
        data: { restaurantId, name: 'Egg Roll', categoryName: 'Rolls', sellingPrice: 100 },
      })
    ).id;

    const addUser = async (key: string, branchId: string, roleCode: string) => {
      const user = await ctx.prisma.user.create({
        data: { fullName: key, email: `${key}@s1.local`, passwordHash },
      });
      await ctx.prisma.userBranchAssignment.create({
        data: {
          userId: user.id,
          restaurantId,
          branchId,
          roleId: roles.get(roleCode)!,
          isOwner: roleCode === 'BRANCH_OWNER',
        },
      });
    };

    for (const key of BRANCHES) {
      const branch = await ctx.prisma.branch.create({
        data: {
          restaurantId,
          name: key,
          slug: key,
          code: key.toUpperCase(),
          addressLine1: '1 Road',
          city: 'Ahmedabad',
          state: 'Gujarat',
          postalCode: '380001',
          latitude: LATITUDE[key],
          longitude: 72.5,
          phone: '9000000000',
          upiVpa: `${key}@test`,
        },
      });
      branchIds[key] = branch.id;
      await ctx.prisma.branchDeliveryConfig.create({
        data: { restaurantId, branchId: branch.id, perKmRate: 12, minimumFee: 40, maxRadiusKm: 50 },
      });
      await addUser(key, branch.id, 'BRANCH_OWNER');
    }
    await addUser('manager', branchIds.dhruv, 'BRANCH_MANAGER');
    await addUser('kitchen', branchIds.dhruv, 'KITCHEN_STAFF');
    await addUser('rider', branchIds.dhruv, 'DELIVERY_RIDER');
    await ctx.prisma.user.create({
      data: { fullName: 'super', email: 'super@s1.local', passwordHash, isSuperAdmin: true },
    });
    for (const who of [...BRANCHES, 'manager', 'kitchen', 'rider', 'super']) {
      tokens[who] = await login(`${who}@s1.local`);
    }

    // One phone number, three branches, different names and addresses
    await deliver('Asha D', 'dhruv', '1 Dhruv Lane').expect(201);
    await deliver('Asha N', 'nitin', '2 Nitin Lane').expect(201);
    await order({
      orderType: 'PICKUP',
      branchId: branchIds.dad,
      customerName: 'Asha Dad',
    }).expect(201);
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  it('saves the same phone number as an independent customer in each receiving branch', async () => {
    const customers = await ctx.prisma.customer.findMany({
      where: { phone: PHONE },
      include: { orders: true, addresses: true },
    });
    const byBranch = new Map(customers.map((c) => [c.branchId, c]));

    expect(customers).toHaveLength(3);
    expect(byBranch.get(branchIds.dhruv)!.fullName).toBe('Asha D');
    expect(byBranch.get(branchIds.nitin)!.fullName).toBe('Asha N');
    expect(byBranch.get(branchIds.dad)!.fullName).toBe('Asha Dad');
    for (const c of customers) {
      expect(c.orders.map((o) => o.branchId)).toEqual([c.branchId]);
      expect(c.addresses.every((a) => a.branchId === c.branchId)).toBe(true);
    }
    expect(byBranch.get(branchIds.dhruv)!.addresses[0]!.addressLine).toContain('1 Dhruv Lane');
    expect(byBranch.get(branchIds.nitin)!.addresses[0]!.addressLine).toContain('2 Nitin Lane');
  });

  it('reuses the branch customer on a repeat order without touching other branches', async () => {
    await deliver('Asha Renamed', 'nitin', '2 Nitin Lane').expect(201);

    expect(await ctx.prisma.customer.count({ where: { phone: PHONE } })).toBe(3);
    const nitin = (await list('nitin', 'nitin').expect(200)).body.data;
    expect(nitin.items).toHaveLength(1);
    expect(nitin.items[0]).toMatchObject({ fullName: 'Asha Renamed', ordersCount: 2 });
    expect(nitin.items[0].addresses).toHaveLength(1);

    const dhruv = (await list('dhruv', 'dhruv').expect(200)).body.data;
    expect(dhruv.items[0]).toMatchObject({ fullName: 'Asha D', ordersCount: 1 });
  });

  it.each(BRANCHES.flatMap((who) => BRANCHES.filter((b) => b !== who).map((b) => [who, b] as const)))(
    'owner %s cannot read customers of branch %s',
    async (who, branch) => {
      const res = await list(who, branch).expect(403);
      expect(JSON.stringify(res.body)).not.toContain('Asha');
    }
  );

  it('allows branch staff who need customers, but not kitchen, riders or Super Admin', async () => {
    await list('manager', 'dhruv').expect(200);
    await list('kitchen', 'dhruv').expect(403);
    await list('rider', 'dhruv').expect(403);
    await list('super', 'dhruv').expect(403);
    await request(app)
      .get(`/api/v1/restaurants/${restaurantId}/branches/${branchIds.dhruv}/customers`)
      .expect(401);
  });

  it('searches and paginates inside the branch only, and exposes no amounts', async () => {
    await order({
      orderType: 'PICKUP',
      branchId: branchIds.dhruv,
      customerName: 'Bharat',
      customerPhone: '9876500002',
    }).expect(201);

    const byPhone = (await list('dhruv', 'dhruv', '?search=500002').expect(200)).body.data;
    expect(byPhone.items.map((c: { fullName: string }) => c.fullName)).toEqual(['Bharat']);
    const byName = (await list('dhruv', 'dhruv', '?search=asha').expect(200)).body.data;
    expect(byName.items.map((c: { fullName: string }) => c.fullName)).toEqual(['Asha D']);

    const page2 = (await list('dhruv', 'dhruv', '?page=2&limit=1').expect(200)).body.data;
    expect(page2).toMatchObject({ page: 2, limit: 1, total: 2, totalPages: 2 });
    expect(page2.items[0].fullName).toBe('Bharat');
    expect(Object.keys(page2.items[0]).sort()).toEqual([
      'addresses', 'createdAt', 'fullName', 'id', 'lastOrderAt', 'ordersCount', 'phone',
    ]);
  });

  it('rejects cross-branch customers, addresses and duplicate phones in the database', async () => {
    const [dhruv, nitin] = await Promise.all(
      (['dhruv', 'nitin'] as const).map((b) =>
        ctx.prisma.customer.findFirstOrThrow({ where: { branchId: branchIds[b], phone: PHONE } })
      )
    );

    await expect(
      ctx.prisma.$executeRaw`UPDATE orders SET customer_id = ${nitin!.id}::uuid WHERE customer_id = ${dhruv!.id}::uuid`
    ).rejects.toThrow(/orders_restaurant_id_branch_id_customer_id_fkey/);
    await expect(
      ctx.prisma.$executeRaw`UPDATE customer_addresses SET customer_id = ${nitin!.id}::uuid WHERE customer_id = ${dhruv!.id}::uuid`
    ).rejects.toThrow(/customer_addresses_restaurant_id_branch_id_customer_id_fkey/);
    await expect(
      ctx.prisma.customer.create({
        data: { restaurantId, branchId: branchIds.dhruv, fullName: 'Copy', phone: PHONE },
      })
    ).rejects.toThrow(/Unique constraint/);
    // Moving or deleting a customer must never drag its orders along
    await expect(
      ctx.prisma.$executeRaw`UPDATE customers SET branch_id = ${branchIds.dad}::uuid, phone = '1' WHERE id = ${dhruv!.id}::uuid`
    ).rejects.toThrow(/fkey/);
    await expect(ctx.prisma.customer.delete({ where: { id: dhruv!.id } })).rejects.toThrow();
  });
});
