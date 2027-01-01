import { exportPKCS8, generateKeyPair } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedRbacCatalog } from '../prisma/seed.js';
import { hashPassword } from '../src/modules/auth/password.service.js';
import {
  FcmPushSender,
  parseServiceAccount,
  type PushMessage,
  type PushSendResult,
} from '../src/modules/notifications/fcm.sender.js';
import {
  createTestContext,
  resetTestDatabase,
  type TestContext,
} from './helpers/test-harness.js';

const PASSWORD = 'OwnerPass@2026!';
const deviceToken = (name: string) => `${name}-device-token-0123456789`;

describe('Push notifications for branch phones', () => {
  let ctx: TestContext;
  let app: TestContext['app'];
  let branchId: string;
  let menuItemId: string;
  let sent: { token: string; message: PushMessage }[];
  let sendImpl: (token: string) => Promise<PushSendResult>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  async function addUser(name: string, roleCode: string, userBranchId: string, restaurantId: string) {
    const user = await ctx.prisma.user.create({
      data: {
        email: `${name}@push.local`,
        fullName: name,
        passwordHash: await hashPassword(PASSWORD),
      },
    });
    const role = await ctx.prisma.role.findFirstOrThrow({
      where: { code: roleCode, restaurantId: null },
    });
    await ctx.prisma.userBranchAssignment.create({
      data: { userId: user.id, restaurantId, branchId: userBranchId, roleId: role.id },
    });
  }

  async function login(name: string) {
    const res = await request(app).post('/api/v1/auth/login').send({
      identifier: `${name}@push.local`,
      password: PASSWORD,
      clientPlatform: 'MOBILE_APP',
    });
    return res.body.data as { accessToken: string; refreshToken: string };
  }

  async function registerPhone(accessToken: string, token: string) {
    const res = await request(app)
      .put('/api/v1/notifications/devices')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ token });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ registered: true, pushEnabled: true });
  }

  async function placeOrder(key?: string) {
    const req = request(app).post('/api/v1/public/r/push-cafe/orders');
    if (key) req.set('X-Idempotency-Key', key);
    return req.send({
      orderType: 'PICKUP',
      paymentMethod: 'UPI',
      branchId,
      customerName: 'Private Customer',
      customerPhone: '9876543210',
      items: [{ menuItemId, quantity: 1 }],
    });
  }

  const sentTokens = () => sent.map((s) => s.token).sort();

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await seedRbacCatalog(ctx.prisma);
    sent = [];
    sendImpl = async () => 'SENT';
    app = ctx.createCustomApp(undefined, {
      pushSender: {
        send: (token, message) => {
          sent.push({ token, message });
          return sendImpl(token);
        },
      },
    });

    const restaurant = await ctx.prisma.restaurant.create({
      data: { name: 'Push Cafe', slug: 'push-cafe', code: 'PSH', currency: 'INR', status: 'ACTIVE' },
    });
    const makeBranch = (slug: string) =>
      ctx.prisma.branch.create({
        data: {
          restaurantId: restaurant.id,
          name: slug,
          slug,
          code: slug.toUpperCase(),
          phone: '+919800000001',
          addressLine1: '1 Test Road',
          city: 'Ahmedabad',
          state: 'Gujarat',
          postalCode: '380009',
          latitude: 23.03,
          longitude: 72.56,
          status: 'ACTIVE',
          isAcceptingOnlineOrders: true,
          upiVpa: 'push@upi',
          upiPayeeName: 'Push Cafe',
        },
      });
    const branch = await makeBranch('main');
    const otherBranch = await makeBranch('other');
    branchId = branch.id;
    await addUser('owner', 'BRANCH_OWNER', branchId, restaurant.id);
    await addUser('kitchen', 'KITCHEN_STAFF', branchId, restaurant.id);
    await addUser('outsider', 'BRANCH_OWNER', otherBranch.id, restaurant.id);
    const item = await ctx.prisma.menuItem.create({
      data: {
        restaurantId: restaurant.id,
        name: 'Egg Roll',
        categoryName: 'Rolls',
        foodType: 'EGG',
        sellingPrice: 120,
        isActive: true,
      },
    });
    menuItemId = item.id;
  });

  it('alerts only phones of the order branch, and only payment verifiers when a customer has paid', async () => {
    for (const name of ['owner', 'kitchen', 'outsider']) {
      await registerPhone((await login(name)).accessToken, deviceToken(name));
    }

    const order = await placeOrder('push-idem-key-0001');
    expect(order.status).toBe(201);
    await vi.waitFor(() =>
      expect(sentTokens()).toEqual([deviceToken('kitchen'), deviceToken('owner')])
    );
    const message = sent[0]!.message;
    expect(message.data).toEqual({
      type: 'ORDER_NEW',
      orderId: order.body.data.orderId,
      branchId,
    });
    expect(message.body).toContain('₹120.00');
    expect(JSON.stringify(message)).not.toContain('Private Customer');

    // A retried checkout is the same order, so it must not ring again.
    expect((await placeOrder('push-idem-key-0001')).status).toBe(200);

    sent = [];
    const tapPaid = () =>
      request(app)
        .post(`/api/v1/public/r/push-cafe/orders/${order.body.data.trackingToken}/upi-claim`)
        .send({});
    const claim = await tapPaid();
    expect(claim.status).toBe(200);
    expect(claim.body.data.paymentStatus).toBe('CUSTOMER_CLAIMED');
    expect(claim.body.data.utrReference).toBeNull();
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    // Tapping again succeeds without alerting the staff twice.
    expect((await tapPaid()).body.data.paymentStatus).toBe('CUSTOMER_CLAIMED');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sentTokens()).toEqual([deviceToken('owner')]);
    expect(sent[0]!.message.data.type).toBe('ORDER_UPI_CLAIMED');
  });

  it('keeps alerting after a session refresh and stops after logout', async () => {
    const owner = await login('owner');
    const kitchen = await login('kitchen');
    await registerPhone(owner.accessToken, deviceToken('owner'));
    await registerPhone(kitchen.accessToken, deviceToken('kitchen'));

    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: owner.refreshToken });
    expect(refreshed.status).toBe(200);
    await placeOrder();
    await vi.waitFor(() => expect(sent).toHaveLength(2));

    sent = [];
    await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${refreshed.body.data.accessToken}`)
      .send({ refreshToken: refreshed.body.data.refreshToken });
    await placeOrder();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sentTokens()).toEqual([deviceToken('kitchen')]);
  });

  it('moves a shared phone to the latest login and replaces a rotated token', async () => {
    await registerPhone((await login('owner')).accessToken, deviceToken('shared'));
    const kitchen = await login('kitchen');
    await registerPhone(kitchen.accessToken, deviceToken('shared'));
    await registerPhone(kitchen.accessToken, deviceToken('rotated'));

    const devices = await ctx.prisma.pushDevice.findMany({ include: { user: true } });
    expect(devices.map((d) => [d.user.fullName, d.token])).toEqual([
      ['kitchen', deviceToken('rotated')],
    ]);
  });

  it('still accepts orders when Firebase fails, and forgets uninstalled phones', async () => {
    await registerPhone((await login('owner')).accessToken, deviceToken('owner'));
    await registerPhone((await login('kitchen')).accessToken, deviceToken('kitchen'));
    sendImpl = async (token) => {
      if (token === deviceToken('owner')) throw new Error('Firebase down');
      return 'UNREGISTERED';
    };

    expect((await placeOrder()).status).toBe(201);
    await vi.waitFor(async () => {
      const left = await ctx.prisma.pushDevice.findMany();
      expect(left.map((d) => d.token)).toEqual([deviceToken('owner')]);
    });
  });

  it('requires a login to register and keeps ordering working with a broken Firebase key', async () => {
    const anonymous = await request(app)
      .put('/api/v1/notifications/devices')
      .send({ token: deviceToken('anon') });
    expect(anonymous.status).toBe(401);

    app = ctx.createCustomApp({ FIREBASE_SERVICE_ACCOUNT_JSON: 'not-a-key' });
    expect((await placeOrder()).status).toBe(201);
  });
});

describe('FcmPushSender', () => {
  const message: PushMessage = { title: 'New order', body: '#1', tag: 'order-1', data: { a: 'b' } };

  async function createSender(responses: Response[]) {
    const { privateKey } = await generateKeyPair('RS256', { extractable: true });
    const account = parseServiceAccount(
      Buffer.from(
        JSON.stringify({
          project_id: 'demo',
          client_email: 'push@demo.iam.gserviceaccount.com',
          private_key: await exportPKCS8(privateKey),
        })
      ).toString('base64')
    );
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return url.includes('oauth2')
        ? Response.json({ access_token: 'google-token', expires_in: 3600 })
        : responses.shift()!;
    }) as unknown as typeof fetch;
    return { sender: new FcmPushSender(account, fetchFn, 1), calls };
  }

  it('signs in once and sends a high-priority message on the orders channel', async () => {
    const { sender, calls } = await createSender([Response.json({}), Response.json({})]);
    await Promise.all([sender.send('a', message), sender.send('b', message)]);

    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1);
    const send = calls.find((c) => c.url.includes('fcm'))!;
    expect(send.url).toBe('https://fcm.googleapis.com/v1/projects/demo/messages:send');
    expect(send.init.headers).toMatchObject({ Authorization: 'Bearer google-token' });
    expect(JSON.parse(send.init.body as string).message).toMatchObject({
      token: 'a',
      android: { priority: 'HIGH', notification: { channel_id: 'restora_orders' } },
    });
  });

  it('retries a temporary failure, reports uninstalled apps, and throws on other errors', async () => {
    const retry = await createSender([new Response('', { status: 503 }), Response.json({})]);
    expect(await retry.sender.send('a', message)).toBe('SENT');

    const gone = await createSender([
      Response.json({ error: { details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 }),
    ]);
    expect(await gone.sender.send('a', message)).toBe('UNREGISTERED');

    const denied = await createSender([new Response('denied', { status: 403 })]);
    await expect(denied.sender.send('a', message)).rejects.toThrow('403');
  });

  it('never repeats key contents in a parse error', () => {
    expect(() => parseServiceAccount('{"private_key": "secret-part"')).toThrow(
      /^Firebase service account is not valid JSON or base64 JSON$/
    );
  });
});
