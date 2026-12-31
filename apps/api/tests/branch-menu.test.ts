import type { BranchMenuItemDto, PublicMenuItem } from '@restora/shared-types';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { createTestContext, type TestContext } from './helpers/test-harness.js';

const PASSWORD = 'Branch@Menu2026!';

describe('Branch menu: add, edit and delete without affecting other branches', () => {
  let ctx: TestContext;
  let restaurantId: string;
  let sharedId: string;
  const branchIds: Record<string, string> = {};
  const tokens: Record<string, string> = {};

  const call = (method: 'get' | 'post' | 'patch' | 'delete', who: string, path = '', branch = who) =>
    request(ctx.app)
      [method](`/api/v1/restaurants/${restaurantId}/branches/${branchIds[branch]}/menu${path}`)
      .set('Authorization', `Bearer ${tokens[who]}`);
  const menu = async (who: string): Promise<BranchMenuItemDto[]> =>
    (await call('get', who).expect(200)).body.data;
  const sold = async (branch?: string): Promise<PublicMenuItem[]> =>
    (
      await request(ctx.app)
        .get(`/api/v1/public/r/pec/menu${branch ? `?branchId=${branchIds[branch]}` : ''}`)
        .expect(200)
    ).body.data.items;
  const soldNames = async (branch?: string) => (await sold(branch)).map((i) => i.name);
  const order = (branch: string, menuItemId: string) =>
    request(ctx.app)
      .post('/api/v1/public/r/pec/orders')
      .send({
        orderType: 'PICKUP', paymentMethod: 'UPI', branchId: branchIds[branch],
        customerName: 'Asha', customerPhone: '9876500001', items: [{ menuItemId, quantity: 1 }],
      });
  const NEW_ITEM = { name: 'Maggi', categoryName: 'Snacks', price: 60, foodType: 'VEG' };

  beforeAll(async () => {
    ctx = await createTestContext();
    const passwordHash = await hashPassword(PASSWORD);
    restaurantId = (
      await ctx.prisma.restaurant.create({ data: { name: 'PEC', slug: 'pec', code: 'PEC' } })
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
    for (const [who, branch, code] of [
      ['dhruv', 'dhruv', 'BRANCH_OWNER'],
      ['nitin', 'nitin', 'BRANCH_OWNER'],
      ['manager', 'dhruv', 'BRANCH_MANAGER'],
      ['cashier', 'dhruv', 'CASHIER'],
    ] as const) {
      const role = await ctx.prisma.role.findFirstOrThrow({ where: { code, restaurantId: null } });
      const user = await ctx.prisma.user.create({
        data: { fullName: who, email: `${who}@menu.local`, passwordHash },
      });
      await ctx.prisma.userBranchAssignment.create({
        data: {
          userId: user.id, restaurantId, branchId: branchIds[branch]!, roleId: role.id,
          isOwner: code === 'BRANCH_OWNER',
        },
      });
      tokens[who] = (
        await request(ctx.app)
          .post('/api/v1/auth/login')
          .send({ identifier: `${who}@menu.local`, password: PASSWORD, clientPlatform: 'ADMIN_WEB' })
          .expect(200)
      ).body.data.accessToken;
    }
  });

  beforeEach(async () => {
    await ctx.prisma.order.deleteMany();
    await ctx.prisma.menuItem.deleteMany();
    sharedId = (
      await ctx.prisma.menuItem.create({
        data: { restaurantId, name: 'Egg Roll', categoryName: 'Rolls', sellingPrice: 100 },
      })
    ).id;
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  it('adds an item that only the adding branch can sell', async () => {
    const { id } = (await call('post', 'dhruv').send(NEW_ITEM).expect(201)).body.data;

    expect(await soldNames('dhruv')).toEqual(['Egg Roll', 'Maggi']);
    expect(await soldNames('nitin')).toEqual(['Egg Roll']);
    expect((await menu('nitin')).map((i) => i.name)).toEqual(['Egg Roll']);
    const before = await sold();
    expect(before.map((i) => [i.name, i.onlyAtBranchName])).toEqual([
      ['Egg Roll', null],
      ['Maggi', 'dhruv'],
    ]);

    await order('dhruv', id).expect(201);
    await order('nitin', id).expect(400);
    await call('patch', 'nitin', `/${id}`).send({ price: 1 }).expect(404);
    await call('delete', 'nitin', `/${id}`).expect(404);

    // Each branch may use the same name; one branch may not use it twice
    await call('post', 'nitin').send({ ...NEW_ITEM, price: 70 }).expect(201);
    await call('post', 'dhruv').send({ ...NEW_ITEM, name: 'MAGGI' }).expect(409);
    await call('post', 'dhruv').send({ ...NEW_ITEM, name: 'egg roll' }).expect(409);
  });

  it('changes the price of a shared item for one branch only', async () => {
    await call('patch', 'dhruv', `/${sharedId}`).send({ price: 120 }).expect(200);
    expect((await sold('dhruv'))[0]!.price).toBe('120.00');
    expect((await sold('nitin'))[0]!.price).toBe('100.00');
    expect((await order('dhruv', sharedId).expect(201)).body.data.totalAmount).toBe('120.00');
  });

  it('gives the branch its own copy when shared details are edited, and moves its recipe', async () => {
    const recipe = await ctx.prisma.recipe.create({
      data: { restaurantId, branchId: branchIds.dhruv!, menuItemId: sharedId },
    });
    const copy = (
      await call('patch', 'dhruv', `/${sharedId}`).send({ name: 'Jumbo Egg Roll', price: 150 }).expect(200)
    ).body.data;

    expect(copy).toMatchObject({ name: 'Jumbo Egg Roll', price: '150.00', isShared: false, isAvailable: true });
    expect(copy.id).not.toBe(sharedId);
    expect(await soldNames('dhruv')).toEqual(['Jumbo Egg Roll']);
    expect((await sold('nitin')).map((i) => [i.id, i.name, i.price])).toEqual([
      [sharedId, 'Egg Roll', '100.00'],
    ]);
    expect((await ctx.prisma.recipe.findUniqueOrThrow({ where: { id: recipe.id } })).menuItemId).toBe(copy.id);

    // A later edit changes the copy, it does not make another one
    await call('patch', 'dhruv', `/${copy.id}`).send({ description: 'Big', price: 160 }).expect(200);
    expect(await ctx.prisma.menuItem.count()).toBe(2);
    expect((await sold('dhruv'))[0]).toMatchObject({ description: 'Big', price: '160.00' });
  });

  it('keeps the name when only the description changes, and blocks putting back a duplicate', async () => {
    await call('patch', 'dhruv', `/${sharedId}`).send({ name: 'Egg Roll', description: 'Spicy' }).expect(200);
    expect(await soldNames('dhruv')).toEqual(['Egg Roll']);
    await call('patch', 'dhruv', `/${sharedId}`).send({ isAvailable: true }).expect(409);
  });

  it('deletes: shared items leave only this branch, own items go for good, past orders stay', async () => {
    const { id } = (await call('post', 'dhruv').send(NEW_ITEM).expect(201)).body.data;
    await order('dhruv', id).expect(201);

    await call('delete', 'dhruv', `/${id}`).expect(200);
    await call('delete', 'dhruv', `/${sharedId}`).expect(200);
    expect(await soldNames('dhruv')).toEqual([]);
    expect(await soldNames('nitin')).toEqual(['Egg Roll']);
    expect((await menu('dhruv')).map((i) => [i.name, i.isAvailable])).toEqual([['Egg Roll', false]]);
    expect((await ctx.prisma.orderItem.findFirstOrThrow()).itemNameSnapshot).toBe('Maggi');

    await call('patch', 'dhruv', `/${sharedId}`).send({ isAvailable: true }).expect(200);
    expect(await soldNames('dhruv')).toEqual(['Egg Roll']);
    await call('post', 'dhruv').send(NEW_ITEM).expect(201); // the name is free again
  });

  it('hides an own item without deleting it', async () => {
    const { id } = (await call('post', 'dhruv').send(NEW_ITEM).expect(201)).body.data;
    await call('patch', 'dhruv', `/${id}`).send({ isAvailable: false }).expect(200);
    expect(await soldNames('dhruv')).toEqual(['Egg Roll']);
    expect(await soldNames()).toEqual(['Egg Roll']);
    await order('dhruv', id).expect(400);
  });

  it('enforces permissions and valid values', async () => {
    await call('get', 'nitin', '', 'dhruv').expect(403);
    await call('post', 'nitin', '', 'dhruv').send(NEW_ITEM).expect(403);
    await call('get', 'manager', '', 'dhruv').expect(200);
    for (const who of ['manager', 'cashier']) {
      await call('post', who, '', 'dhruv').send(NEW_ITEM).expect(403);
      await call('delete', who, `/${sharedId}`, 'dhruv').expect(403);
    }
    for (const bad of [{ price: 0 }, { price: -1 }, { price: 1.234 }, { name: ' ' }, { imageUrl: 'javascript:alert(1)' }]) {
      await call('post', 'dhruv').send({ ...NEW_ITEM, ...bad }).expect(400);
    }
    await call('patch', 'dhruv', `/${sharedId}`).send({}).expect(400);
    // The database also refuses two shared items with one name
    await expect(
      ctx.prisma.menuItem.create({
        data: { restaurantId, name: 'Egg Roll', categoryName: 'Rolls', sellingPrice: 1 },
      })
    ).rejects.toThrow(/Unique constraint/);
  });
});
