import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PERMISSION_DEFINITIONS, ROLE_CODES } from '@restora/shared-types';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { seedRbacCatalog } from '../prisma/seed.js';
import {
  createTestContext,
  resetTestDatabase,
  type TestContext,
} from './helpers/test-harness.js';

describe('Database Migrations, RBAC Catalog Parity, Backups & Rate Limiting', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await seedRbacCatalog(ctx.prisma);
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  it('has applied Prisma migrations and seeded all system roles and permissions', async () => {
    const appliedMigrations = await ctx.prisma.$queryRaw<
      Array<{ migration_name: string; finished_at: Date | null }>
    >`
      SELECT migration_name, finished_at
      FROM _prisma_migrations
      WHERE rolled_back_at IS NULL
      ORDER BY started_at ASC
    `;

    expect(appliedMigrations.length).toBeGreaterThanOrEqual(2);
    expect(appliedMigrations.every((m) => m.finished_at !== null)).toBe(true);

    const dbRoles = await ctx.prisma.role.findMany({
      where: { restaurantId: null },
    });
    expect(dbRoles.map((r) => r.code).sort()).toEqual([...ROLE_CODES].sort());

    const dbPermissions = await ctx.prisma.permission.findMany();
    expect(dbPermissions).toHaveLength(PERMISSION_DEFINITIONS.length);

    // Verify users CHECK constraint rejects account with neither email nor phone
    const dummyHash = await hashPassword('Restora@2026Strong!');
    await expect(
      ctx.prisma.$executeRaw`
        INSERT INTO users (id, full_name, password_hash, updated_at)
        VALUES (gen_random_uuid(), 'Invalid User', ${dummyHash}, NOW())
      `
    ).rejects.toThrow(/chk_users_contact/);
  });

  it('returns identical capability manifest across ADMIN_WEB and MOBILE_APP', async () => {
    const pass = 'Restora@2026Strong!';
    const superUser = await ctx.prisma.user.create({
      data: {
        fullName: 'Jayesh',
        email: 'jayesh@restora.local',
        passwordHash: await hashPassword(pass),
        isSuperAdmin: true,
      },
    });

    const r = await ctx.prisma.restaurant.create({
      data: {
        name: 'Prabhu Egg Center',
        slug: 'prabhu-egg-center',
        code: 'PRABHU',
        createdById: superUser.id,
      },
    });
    const b = await ctx.prisma.branch.create({
      data: {
        restaurantId: r.id,
        name: 'Dad',
        slug: 'dad',
        code: 'PEC-DAD',
        addressLine1: '303 South Rd',
        city: 'Pune',
        state: 'MH',
        postalCode: '411003',
        latitude: 18.51,
        longitude: 73.85,
        phone: '9800000003',
      },
    });
    const ownerRole = await ctx.prisma.role.findFirstOrThrow({
      where: { restaurantId: null, code: 'BRANCH_OWNER' },
    });
    await ctx.prisma.user.create({
      data: {
        fullName: 'Dad',
        email: 'dad@prabhu.local',
        passwordHash: await hashPassword(pass),
        branchAssignments: {
          create: {
            restaurantId: r.id,
            branchId: b.id,
            roleId: ownerRole.id,
            isOwner: true,
          },
        },
      },
    });

    const webRes = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: 'dad@prabhu.local',
      password: pass,
      clientPlatform: 'ADMIN_WEB',
    });
    const mobileRes = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: 'dad@prabhu.local',
      password: pass,
      clientPlatform: 'MOBILE_APP',
    });

    expect(webRes.status).toBe(200);
    expect(mobileRes.status).toBe(200);
    expect(webRes.body.data.me.assignments[0].permissions.sort()).toEqual(
      mobileRes.body.data.me.assignments[0].permissions.sort()
    );
  });

  it('queues platform backup jobs only for Super Admin and logs to audit trail', async () => {
    const pass = 'Restora@2026Strong!';
    await ctx.prisma.user.create({
      data: {
        fullName: 'Jayesh',
        email: 'jayesh@restora.local',
        passwordHash: await hashPassword(pass),
        isSuperAdmin: true,
      },
    });
    const login = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: 'jayesh@restora.local',
      password: pass,
      clientPlatform: 'MOBILE_APP',
    });
    const token = login.body.data.accessToken as string;

    const queueRes = await request(ctx.app)
      .post('/api/v1/platform/backups')
      .set('Authorization', `Bearer ${token}`)
      .send({ scope: 'PLATFORM', notes: 'Pre-upgrade snapshot' });

    expect(queueRes.status).toBe(201);
    expect(queueRes.body.data.scope).toBe('PLATFORM');
    expect(queueRes.body.data.status).toBe('QUEUED');

    const audit = await ctx.prisma.auditLog.findFirst({
      where: { action: 'PLATFORM_BACKUP_QUEUED' },
    });
    expect(audit).toBeTruthy();
  });

  it('enforces auth rate limiting when AUTH_RATE_LIMIT_MAX is exceeded', async () => {
    const strictApp = ctx.createCustomApp({ AUTH_RATE_LIMIT_MAX: '2' });

    const r1 = await request(strictApp).post('/api/v1/auth/login').send({
      identifier: 'nobody@restora.local',
      password: 'WrongPassword@1',
    });
    const r2 = await request(strictApp).post('/api/v1/auth/login').send({
      identifier: 'nobody@restora.local',
      password: 'WrongPassword@1',
    });
    const r3 = await request(strictApp).post('/api/v1/auth/login').send({
      identifier: 'nobody@restora.local',
      password: 'WrongPassword@1',
    });

    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(429);
    expect(r3.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
