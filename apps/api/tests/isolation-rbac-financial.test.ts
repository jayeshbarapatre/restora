import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { seedRbacCatalog } from '../prisma/seed.js';
import {
  createTestContext,
  resetTestDatabase,
  type TestContext,
} from './helpers/test-harness.js';

describe('Multi-Tenant Isolation, Branch Isolation, RBAC & Financial Privacy', () => {
  let ctx: TestContext;

  const password = 'Restora@2026Strong!';
  let jayeshToken: string;
  let dhruvToken: string;
  let nitinToken: string;
  let kitchenToken: string;
  let foreignOwnerToken: string;

  let prabhuRestaurantId: string;
  let foreignRestaurantId: string;
  let dhruvBranchId: string;
  let nitinBranchId: string;
  let foreignBranchId: string;
  let jayeshUserId: string;
  let nitinUserId: string;

  async function loginAs(email: string): Promise<string> {
    const res = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: email,
      password,
      clientPlatform: 'MOBILE_APP',
    });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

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
    jayeshUserId = jayesh.id;
    jayeshToken = await loginAs('jayesh@restora.local');

    // Super Admin dynamically creates two independent restaurants
    const r1Res = await request(ctx.app)
      .post('/api/v1/platform/restaurants')
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        name: 'Prabhu Egg Center',
        slug: 'prabhu-egg-center',
        code: 'PRABHU',
      });
    expect(r1Res.status).toBe(201);
    prabhuRestaurantId = r1Res.body.data.id;

    const r2Res = await request(ctx.app)
      .post('/api/v1/platform/restaurants')
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        name: 'Spice Villa',
        slug: 'spice-villa',
        code: 'SPICE',
      });
    expect(r2Res.status).toBe(201);
    foreignRestaurantId = r2Res.body.data.id;

    // Dynamically create branches
    const b1Res = await request(ctx.app)
      .post(`/api/v1/restaurants/${prabhuRestaurantId}/branches`)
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
        upiVpa: 'dhruv.pec@upi',
        upiPayeeName: 'Prabhu Egg Center Dhruv',
      });
    expect(b1Res.status).toBe(201);
    dhruvBranchId = b1Res.body.data.id;

    const b2Res = await request(ctx.app)
      .post(`/api/v1/restaurants/${prabhuRestaurantId}/branches`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        name: 'Nitin',
        slug: 'nitin',
        code: 'PEC-NITIN',
        addressLine1: '202 East Ave',
        city: 'Pune',
        state: 'MH',
        postalCode: '411002',
        latitude: 18.53043,
        longitude: 73.876744,
        phone: '9800000002',
        upiVpa: 'nitin.pec@upi',
        upiPayeeName: 'Prabhu Egg Center Nitin',
      });
    expect(b2Res.status).toBe(201);
    nitinBranchId = b2Res.body.data.id;

    const bForeignRes = await request(ctx.app)
      .post(`/api/v1/restaurants/${foreignRestaurantId}/branches`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        name: 'Main Branch',
        slug: 'main',
        code: 'SV-MAIN',
        addressLine1: '500 West Blvd',
        city: 'Mumbai',
        state: 'MH',
        postalCode: '400001',
        latitude: 19.07609,
        longitude: 72.877426,
        phone: '9800000009',
      });
    expect(bForeignRes.status).toBe(201);
    foreignBranchId = bForeignRes.body.data.id;

    // Assign independent branch owners & kitchen staff
    const dhruvUserRes = await request(ctx.app)
      .post(`/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/users`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        fullName: 'Dhruv',
        email: 'dhruv@prabhu.local',
        password,
        roleCode: 'BRANCH_OWNER',
        isOwner: true,
      });
    expect(dhruvUserRes.status).toBe(201);
    dhruvToken = await loginAs('dhruv@prabhu.local');

    const nitinUserRes = await request(ctx.app)
      .post(`/api/v1/restaurants/${prabhuRestaurantId}/branches/${nitinBranchId}/users`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        fullName: 'Nitin',
        email: 'nitin@prabhu.local',
        password,
        roleCode: 'BRANCH_OWNER',
        isOwner: true,
      });
    expect(nitinUserRes.status).toBe(201);
    nitinUserId = nitinUserRes.body.data.user.id;
    nitinToken = await loginAs('nitin@prabhu.local');

    const kitchenRes = await request(ctx.app)
      .post(`/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/users`)
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        fullName: 'Chef Ramesh',
        email: 'chef@prabhu.local',
        password,
        roleCode: 'KITCHEN_STAFF',
        isOwner: false,
      });
    expect(kitchenRes.status).toBe(201);
    kitchenToken = await loginAs('chef@prabhu.local');

    const foreignUserRes = await request(ctx.app)
      .post(`/api/v1/restaurants/${foreignRestaurantId}/branches/${foreignBranchId}/users`)
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        fullName: 'Foreign Owner',
        email: 'owner@spice.local',
        password,
        roleCode: 'BRANCH_OWNER',
        isOwner: true,
      });
    expect(foreignUserRes.status).toBe(201);
    foreignOwnerToken = await loginAs('owner@spice.local');
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  it('prevents cross-restaurant data access and IDOR parameter tampering', async () => {
    // Dhruv cannot read Spice Villa restaurant or branches
    const res1 = await request(ctx.app)
      .get(`/api/v1/restaurants/${foreignRestaurantId}`)
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(res1.status).toBe(403);

    const res2 = await request(ctx.app)
      .get(`/api/v1/restaurants/${foreignRestaurantId}/branches/${foreignBranchId}`)
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(res2.status).toBe(403);

    // Foreign owner cannot read Prabhu branches
    const res3 = await request(ctx.app)
      .get(`/api/v1/restaurants/${prabhuRestaurantId}/branches`)
      .set('Authorization', `Bearer ${foreignOwnerToken}`);
    expect(res3.status).toBe(403);

    // Mismatched restaurantId/branchId pair in URL blocked
    const mismatchRes = await request(ctx.app)
      .get(`/api/v1/restaurants/${foreignRestaurantId}/branches/${dhruvBranchId}`)
      .set('Authorization', `Bearer ${foreignOwnerToken}`);
    expect(mismatchRes.status).toBe(403);

    // Non-Super-Admin cannot call /platform endpoints
    const nonSuperAdminPlatform = await request(ctx.app)
      .get('/api/v1/platform/restaurants')
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(nonSuperAdminPlatform.status).toBe(403);
  });

  it('enforces strict branch isolation and view-only non-financial cross-branch grants', async () => {
    // Dhruv sees only Dhruv branch initially
    const listBefore = await request(ctx.app)
      .get(`/api/v1/restaurants/${prabhuRestaurantId}/branches`)
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(listBefore.status).toBe(200);
    expect(listBefore.body.data).toHaveLength(1);
    expect(listBefore.body.data[0].id).toBe(dhruvBranchId);

    // Nitin cannot view Dhruv branch without CrossBranchViewGrant
    const nitinReadDhruvDenied = await request(ctx.app)
      .get(`/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}`)
      .set('Authorization', `Bearer ${nitinToken}`);
    expect(nitinReadDhruvDenied.status).toBe(403);

    // Reject CrossBranchViewGrant if it attempts to include a financial module
    const badCrossGrant = await request(ctx.app)
      .post(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/cross-branch-grants`
      )
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        granteeUserId: nitinUserId,
        allowedModules: ['daily_sales'],
        reason: 'Trying to sneak financial access',
      });
    expect(badCrossGrant.status).toBe(400);

    // Dhruv grants Nitin view-only non-financial access to 'restaurants' module
    const goodCrossGrant = await request(ctx.app)
      .post(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/cross-branch-grants`
      )
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        granteeUserId: nitinUserId,
        allowedModules: ['restaurants', 'orders'],
        reason: 'Operational overview while Dhruv travels',
      });
    expect(goodCrossGrant.status).toBe(201);

    // Nitin CAN now read Dhruv branch non-financial profile
    const nitinReadDhruvAllowed = await request(ctx.app)
      .get(`/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}`)
      .set('Authorization', `Bearer ${nitinToken}`);
    expect(nitinReadDhruvAllowed.status).toBe(200);

    // Nitin CANNOT mutate Dhruv branch settings
    const nitinWriteDhruvBlocked = await request(ctx.app)
      .patch(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/settings`
      )
      .set('Authorization', `Bearer ${nitinToken}`)
      .send({ isAcceptingOnlineOrders: false });
    expect(nitinWriteDhruvBlocked.status).toBe(403);

    // CrossBranchViewGrant NEVER grants access to branch financial records
    const nitinFinDenied = await request(ctx.app)
      .get(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/daily-sales-closes`
      )
      .set('Authorization', `Bearer ${nitinToken}`);
    expect(nitinFinDenied.status).toBe(403);
  });

  it('enforces financial privacy: own branch only, no consolidated reports, Super Admin requires explicit grant', async () => {
    // Consolidated financial endpoint strictly forbidden even for Super Admin and Owners
    const consolidatedSuper = await request(ctx.app)
      .get(`/api/v1/restaurants/${prabhuRestaurantId}/financials/consolidated`)
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(consolidatedSuper.status).toBe(403);
    expect(consolidatedSuper.body.error.code).toBe(
      'CONSOLIDATED_FINANCIALS_PROHIBITED'
    );

    const consolidatedOwner = await request(ctx.app)
      .get(`/api/v1/restaurants/${prabhuRestaurantId}/financials/consolidated`)
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(consolidatedOwner.status).toBe(403);
    expect(consolidatedOwner.body.error.code).toBe(
      'CONSOLIDATED_FINANCIALS_PROHIBITED'
    );

    // Dhruv records daily sales close for Dhruv branch
    const closeRes = await request(ctx.app)
      .post(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/daily-sales-closes`
      )
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        businessDate: '2026-12-31',
        cashSalesTotal: 4500,
        upiSalesTotal: 7800,
        declaredCashAmount: 4500,
        orderCount: 42,
      });
    expect(closeRes.status).toBe(201);
    expect(closeRes.body.data.grossSalesTotal).toBe('12300');

    // Dhruv reads own branch financial records
    const dhruvReadOwn = await request(ctx.app)
      .get(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/daily-sales-closes`
      )
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(dhruvReadOwn.status).toBe(200);
    expect(dhruvReadOwn.body.data).toHaveLength(1);

    // Nitin (co-owner of another branch) cannot read Dhruv's financial records
    const nitinReadDhruv = await request(ctx.app)
      .get(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/daily-sales-closes`
      )
      .set('Authorization', `Bearer ${nitinToken}`);
    expect(nitinReadDhruv.status).toBe(403);

    // Kitchen staff cannot read financial records or settings
    const kitchenFinDenied = await request(ctx.app)
      .get(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/daily-sales-closes`
      )
      .set('Authorization', `Bearer ${kitchenToken}`);
    expect(kitchenFinDenied.status).toBe(403);

    // Super Admin Jayesh CANNOT see Dhruv financial records without explicit FinancialAccessGrant
    const jayeshBlocked = await request(ctx.app)
      .get(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/daily-sales-closes`
      )
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(jayeshBlocked.status).toBe(403);
    expect(jayeshBlocked.body.error.code).toBe('FINANCIAL_ACCESS_GRANT_REQUIRED');

    // Super Admin cannot self-grant financial access
    const jayeshSelfGrant = await request(ctx.app)
      .post(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/financial-grants`
      )
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        granteeUserId: jayeshUserId,
        accessLevel: 'READ_ONLY',
        reason: 'Self-grant attempt',
      });
    expect(jayeshSelfGrant.status).toBe(403);

    // Dhruv explicitly grants Jayesh READ_ONLY financial access
    const grantRes = await request(ctx.app)
      .post(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/financial-grants`
      )
      .set('Authorization', `Bearer ${dhruvToken}`)
      .send({
        granteeUserId: jayeshUserId,
        accessLevel: 'READ_ONLY',
        reason: 'Support audit review requested by owner',
      });
    expect(grantRes.status).toBe(201);
    const grantId = grantRes.body.data.id as string;

    // Now Jayesh CAN read Dhruv financials (and audit log records FINANCIAL_GRANT_ACCESSED)
    const jayeshAllowedRead = await request(ctx.app)
      .get(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/daily-sales-closes`
      )
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(jayeshAllowedRead.status).toBe(200);
    expect(jayeshAllowedRead.body.data).toHaveLength(1);

    // Jayesh STILL cannot write to Dhruv financials while grant is READ_ONLY
    const jayeshWriteDenied = await request(ctx.app)
      .post(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/daily-sales-closes`
      )
      .set('Authorization', `Bearer ${jayeshToken}`)
      .send({
        businessDate: '2026-12-30',
        cashSalesTotal: 100,
        upiSalesTotal: 100,
        declaredCashAmount: 100,
        orderCount: 1,
      });
    expect(jayeshWriteDenied.status).toBe(403);

    // Jayesh STILL cannot read Nitin financials (grant is strictly per-branch!)
    const jayeshNitinBlocked = await request(ctx.app)
      .get(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${nitinBranchId}/daily-sales-closes`
      )
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(jayeshNitinBlocked.status).toBe(403);

    // Dhruv revokes the grant; Jayesh is immediately blocked again
    const revokeRes = await request(ctx.app)
      .delete(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/financial-grants/${grantId}`
      )
      .set('Authorization', `Bearer ${dhruvToken}`);
    expect(revokeRes.status).toBe(200);

    const jayeshAfterRevoke = await request(ctx.app)
      .get(
        `/api/v1/restaurants/${prabhuRestaurantId}/branches/${dhruvBranchId}/daily-sales-closes`
      )
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(jayeshAfterRevoke.status).toBe(403);

    // Verify 403 denials on long branch financial URLs are recorded cleanly in audit_logs
    const securityDenials = await ctx.prisma.auditLog.findMany({
      where: { action: 'SECURITY_ACCESS_DENIED' },
    });
    expect(securityDenials.length).toBeGreaterThanOrEqual(5);
  });

  it('enforces database composite FK constraint preventing cross-tenant branch references and creates audit logs', async () => {
    // Attempt raw insert linking foreignRestaurantId with dhruvBranchId
    await expect(
      ctx.prisma.$executeRaw`
        INSERT INTO daily_sales_closes (
          id, restaurant_id, branch_id, business_date,
          cash_sales_total, upi_sales_total, gross_sales_total,
          order_count, declared_cash_amount, cash_variance_amount
        ) VALUES (
          gen_random_uuid(), ${foreignRestaurantId}::uuid, ${dhruvBranchId}::uuid, '2026-12-31'::date,
          0, 0, 0, 0, 0, 0
        )
      `
    ).rejects.toThrow();

    // Verify platform audit logs exclude financial entity records
    const platformAudits = await request(ctx.app)
      .get('/api/v1/platform/audit-logs')
      .set('Authorization', `Bearer ${jayeshToken}`);
    expect(platformAudits.status).toBe(200);
    const entityTypes = (
      platformAudits.body.data as Array<{ entityType: string }>
    ).map((a) => a.entityType);
    expect(entityTypes).not.toContain('daily_sales_close');
  });
});
