import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { seedRbacCatalog } from '../prisma/seed.js';
import {
  createTestContext,
  resetTestDatabase,
  type TestContext,
} from './helpers/test-harness.js';

describe('Phase 2 Admin Panel Backend Endpoints & Security', () => {
  let ctx: TestContext;
  const password = 'Restora@2026Strong!';
  let jayeshToken: string;
  let dhruvToken: string;
  let restaurantId: string;
  let dhruvBranchId: string;
  let jayeshId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await seedRbacCatalog(ctx.prisma);

    const passwordHash = await hashPassword(password);
    const jayesh = await ctx.prisma.user.create({
      data: {
        fullName: 'Jayesh',
        email: 'jayesh@restora.local',
        passwordHash,
        isSuperAdmin: true,
      },
    });
    jayeshId = jayesh.id;

    const jayeshLogin = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: 'jayesh@restora.local',
      password,
      clientPlatform: 'MOBILE_APP',
    });
    jayeshToken = jayeshLogin.body.data.accessToken;

    const restRes = await request(ctx.app)
      .post('/api/v1/platform/restaurants')
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        name: 'Prabhu Egg Center',
        slug: 'prabhu-egg-center',
        code: 'PRABHU',
      });
    restaurantId = restRes.body.data.id;

    const branchRes = await request(ctx.app)
      .post(`/api/v1/restaurants/${restaurantId}/branches`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        name: 'Dhruv',
        slug: 'dhruv',
        code: 'PEC-DHRUV',
        addressLine1: '101 Main Road',
        city: 'Pune',
        state: 'MH',
        postalCode: '411001',
        latitude: 18.52043,
        longitude: 73.856744,
        phone: '9800000001',
        upiVpa: 'dhruv@upi',
        upiPayeeName: 'Dhruv PEC',
      });
    dhruvBranchId = branchRes.body.data.id;

    const dhruvUser = await request(ctx.app)
      .post(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/users`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        fullName: 'Dhruv',
        email: 'dhruv@prabhu.local',
        password,
        roleCode: 'BRANCH_OWNER',
        isOwner: true,
      });
    expect(dhruvUser.status).toBe(201);

    const dhruvLogin = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: 'dhruv@prabhu.local',
      password,
      clientPlatform: 'MOBILE_APP',
    });
    dhruvToken = dhruvLogin.body.data.accessToken;
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  it('provides real operational Super Admin dashboard without financial data', async () => {
    const dashRes = await request(ctx.app)
      .get('/api/v1/platform/dashboard')
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.totals.restaurantsTotal).toBe(1);
    expect(dashRes.body.data.totals.branchesTotal).toBe(1);
    expect(dashRes.body.data.totals.ownersTotal).toBe(1);
    expect(dashRes.body.data.dailyActivitySeries).toHaveLength(7);

    // Non-Super-Admin cannot access Super Admin dashboard
    const denied = await request(ctx.app)
      .get('/api/v1/platform/dashboard')
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(denied.status).toBe(403);
  });

  it('supports restaurant configuration, branch edit, and branch activation/deactivation/archiving', async () => {
    const cfgRes = await request(ctx.app)
      .patch(`/api/v1/platform/restaurants/${restaurantId}`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({ name: 'Prabhu Egg Center Pvt', timezone: 'Asia/Kolkata' });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.name).toBe('Prabhu Egg Center Pvt');

    const editBranch = await request(ctx.app)
      .patch(`/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ city: 'Nagpur', upiVpa: 'dhruv.nagpur@upi' });
    expect(editBranch.status).toBe(200);
    expect(editBranch.body.data.city).toBe('Nagpur');

    const deactivate = await request(ctx.app)
      .patch(
        `/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/status`
      )
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({ status: 'INACTIVE', reason: 'Maintenance window' });
    expect(deactivate.status).toBe(200);
    expect(deactivate.body.data.status).toBe('INACTIVE');
    expect(deactivate.body.data.isAcceptingOnlineOrders).toBe(false);

    const archive = await request(ctx.app)
      .patch(
        `/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/status`
      )
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({ status: 'ARCHIVED', reason: 'Relocated branch' });
    expect(archive.status).toBe(200);
    expect(archive.body.data.status).toBe('ARCHIVED');

    // Owner receives real notification about branch status changes
    const notifRes = await request(ctx.app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.data.unreadCount).toBeGreaterThanOrEqual(2);
  });

  it('supports roles catalog, owner/staff directory, grant listing, and notifications read-all', async () => {
    const rolesRes = await request(ctx.app)
      .get('/api/v1/rbac/roles')
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(rolesRes.status).toBe(200);
    expect(rolesRes.body.data.length).toBe(8);

    const ownersRes = await request(ctx.app)
      .get('/api/v1/platform/owners')
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(ownersRes.status).toBe(200);
    expect(ownersRes.body.data).toHaveLength(1);
    expect(ownersRes.body.data[0].user.email).toBe('dhruv@prabhu.local');

    // Branch owner grants financial access to Jayesh & views grant list
    const grantRes = await request(ctx.app)
      .post(
        `/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/financial-grants`
      )
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        granteeUserId: jayeshId,
        accessLevel: 'READ_ONLY',
        reason: 'Tax review',
      });
    expect(grantRes.status).toBe(201);

    const listGrants = await request(ctx.app)
      .get(
        `/api/v1/restaurants/${restaurantId}/branches/${dhruvBranchId}/financial-grants`
      )
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(listGrants.status).toBe(200);
    expect(listGrants.body.data).toHaveLength(1);

    // Jayesh receives notification for financial grant and marks read
    const jNotif = await request(ctx.app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(jNotif.status).toBe(200);
    expect(jNotif.body.data.unreadCount).toBe(1);

    const readAll = await request(ctx.app)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(readAll.status).toBe(200);
    expect(readAll.body.data.markedReadCount).toBe(1);
  });

  it('supports profile update, password change with session rotation, and active sessions list', async () => {
    const profRes = await request(ctx.app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({ fullName: 'Dhruv Prabhu', phone: '9876543210' });
    expect(profRes.status).toBe(200);
    expect(profRes.body.data.fullName).toBe('Dhruv Prabhu');

    const sessionsRes = await request(ctx.app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(sessionsRes.status).toBe(200);
    expect(sessionsRes.body.data).toHaveLength(1);
    expect(sessionsRes.body.data[0].isCurrent).toBe(true);

    const changeRes = await request(ctx.app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        currentPassword: password,
        newPassword: 'Updated@2026Strong!',
      });
    expect(changeRes.status).toBe(200);
    const rotatedAccess = changeRes.body.data.accessToken as string;

    // Previous access token invalidated after tokenVersion bump
    const oldAccessCheck = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(oldAccessCheck.status).toBe(401);

    // Rotated token works cleanly
    const newAccessCheck = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${rotatedAccess}`);
    expect(newAccessCheck.status).toBe(200);
  });
});
