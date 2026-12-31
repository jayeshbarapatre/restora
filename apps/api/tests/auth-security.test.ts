import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/modules/auth/password.service.js';
import {
  createTestContext,
  resetTestDatabase,
  type TestContext,
} from './helpers/test-harness.js';
import { seedRbacCatalog } from '../prisma/seed.js';

describe('Authentication, Sessions, Password Reset, Docs & Audit Security', () => {
  let ctx: TestContext;
  let userEmail = 'jayesh@restora.local';
  const strongPass = 'Restora@2026Strong!';

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase(ctx.prisma);
    await seedRbacCatalog(ctx.prisma);
    ctx.resetPayloads.length = 0;

    await ctx.prisma.user.create({
      data: {
        fullName: 'Jayesh Admin',
        email: userEmail,
        phone: '9999900001',
        passwordHash: await hashPassword(strongPass),
        isSuperAdmin: true,
      },
    });
  });

  afterAll(async () => {
    await ctx.prisma.$disconnect();
  });

  it('serves API healthcheck and OpenAPI/Swagger documentation', async () => {
    const healthRes = await request(ctx.app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.success).toBe(true);
    expect(healthRes.body.data.database).toBe('connected');
    expect(healthRes.headers['x-request-id']).toBeTruthy();

    const specRes = await request(ctx.app).get('/api/v1/openapi.json');
    expect(specRes.status).toBe(200);
    expect(specRes.body.openapi).toBe('3.1.0');
    expect(specRes.body.paths['/auth/login']).toBeDefined();

    const docsRes = await request(ctx.app).get('/api/v1/docs/');
    expect(docsRes.status).toBe(200);
    expect(docsRes.text).toContain('Swagger UI');
  });

  it('logs in via ADMIN_WEB (HttpOnly cookie), refreshes, logs out, and invalidates access token immediately', async () => {
    const agent = request.agent(ctx.app);

    const loginRes = await agent.post('/api/v1/auth/login').send({
      identifier: userEmail,
      password: strongPass,
      clientPlatform: 'ADMIN_WEB',
      deviceName: 'Chrome Desktop',
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.success).toBe(true);
    expect(loginRes.body.data.accessToken).toBeTruthy();
    // Refresh token must stay inside HttpOnly cookie for ADMIN_WEB, never JSON body
    expect(loginRes.body.data.refreshToken).toBeUndefined();
    const setCookieHeader = loginRes.headers['set-cookie'] as unknown as string[];
    expect(setCookieHeader?.some((c) => c.includes('restora_refresh_token') && c.includes('HttpOnly'))).toBe(true);

    const firstToken = loginRes.body.data.accessToken as string;

    const meRes = await agent
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${firstToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.isSuperAdmin).toBe(true);

    const refreshRes = await agent.post('/api/v1/auth/refresh').send({});
    expect(refreshRes.status).toBe(200);
    const refreshedToken = refreshRes.body.data.accessToken as string;
    expect(refreshedToken).toBeTruthy();

    // Old session access token should now fail because old session was rotated/revoked
    const staleMeRes = await agent
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${firstToken}`);
    expect(staleMeRes.status).toBe(401);

    const logoutRes = await agent
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${refreshedToken}`)
      .send({});
    expect(logoutRes.status).toBe(200);

    const postLogoutMe = await agent
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshedToken}`);
    expect(postLogoutMe.status).toBe(401);
  });

  it('detects refresh token reuse on MOBILE_APP and revokes entire token family', async () => {
    const loginRes = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: userEmail,
      password: strongPass,
      clientPlatform: 'MOBILE_APP',
      deviceName: 'Flutter Pixel',
    });

    expect(loginRes.status).toBe(200);
    const token1 = loginRes.body.data.refreshToken as string;
    expect(token1).toBeTruthy();

    const refresh1 = await request(ctx.app).post('/api/v1/auth/refresh').send({
      refreshToken: token1,
    });
    expect(refresh1.status).toBe(200);
    const token2 = refresh1.body.data.refreshToken as string;
    expect(token2).not.toBe(token1);

    // Attacker replays rotated token1
    const reuseAttempt = await request(ctx.app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: token1 });
    expect(reuseAttempt.status).toBe(401);

    // Legitimate token2 from same family must now also be revoked
    const victimAfterReuse = await request(ctx.app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: token2 });
    expect(victimAfterReuse.status).toBe(401);

    const reuseAudit = await ctx.prisma.auditLog.findFirst({
      where: { action: 'AUTH_REFRESH_REUSE_DETECTED' },
    });
    expect(reuseAudit).toBeTruthy();
  });

  it('rejects invalid credentials, locks account after 5 failures, and logs failed attempts', async () => {
    const unknownRes = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: 'nobody@restora.local',
      password: 'WrongPassword@1',
    });
    expect(unknownRes.status).toBe(401);
    expect(unknownRes.body.error.code).toBe('INVALID_CREDENTIALS');

    for (let i = 0; i < 4; i++) {
      const badRes = await request(ctx.app).post('/api/v1/auth/login').send({
        identifier: userEmail,
        password: 'WrongPassword@1',
      });
      expect(badRes.status).toBe(401);
    }

    // 5th failure triggers lock
    const fifthRes = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: userEmail,
      password: 'WrongPassword@1',
    });
    expect(fifthRes.status).toBe(423);
    expect(fifthRes.body.error.code).toBe('ACCOUNT_LOCKED');

    // Even valid password must be blocked while locked
    const whileLockedRes = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: userEmail,
      password: strongPass,
    });
    expect(whileLockedRes.status).toBe(423);

    const lockAudit = await ctx.prisma.auditLog.findFirst({
      where: { action: 'AUTH_ACCOUNT_LOCKED' },
    });
    expect(lockAudit).toBeTruthy();
  });

  it('supports secure password reset flow and revokes prior sessions', async () => {
    const loginRes = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: userEmail,
      password: strongPass,
      clientPlatform: 'MOBILE_APP',
    });
    const oldAccess = loginRes.body.data.accessToken as string;

    const reqResetRes = await request(ctx.app)
      .post('/api/v1/auth/password-reset/request')
      .send({ identifier: userEmail });
    expect(reqResetRes.status).toBe(202);
    // Token must never be returned in HTTP response
    expect(JSON.stringify(reqResetRes.body)).not.toContain(
      ctx.resetPayloads[0]?.rawToken ?? 'NONEXISTENT'
    );
    expect(ctx.resetPayloads).toHaveLength(1);

    const rawResetToken = ctx.resetPayloads[0]!.rawToken;
    const newPass = 'NewRestora@2026Strong!';

    const confirmRes = await request(ctx.app)
      .post('/api/v1/auth/password-reset/confirm')
      .send({ token: rawResetToken, newPassword: newPass });
    expect(confirmRes.status).toBe(200);

    // Prior session must be invalid immediately
    const oldSessionCheck = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccess}`);
    expect(oldSessionCheck.status).toBe(401);

    // Old password rejected, new password succeeds
    const oldPassLogin = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: userEmail,
      password: strongPass,
    });
    expect(oldPassLogin.status).toBe(401);

    const newPassLogin = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: userEmail,
      password: newPass,
    });
    expect(newPassLogin.status).toBe(200);

    // Reusing same reset token fails
    const replayReset = await request(ctx.app)
      .post('/api/v1/auth/password-reset/confirm')
      .send({ token: rawResetToken, newPassword: 'Another@Password1!' });
    expect(replayReset.status).toBe(401);
  });

  it('rejects unauthenticated requests and malformed validation payloads', async () => {
    const unauth = await request(ctx.app).get('/api/v1/platform/restaurants');
    expect(unauth.status).toBe(401);
    expect(unauth.body.error.code).toBe('UNAUTHORIZED');

    const badValidation = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: 'a',
      password: '',
    });
    expect(badValidation.status).toBe(400);
    expect(badValidation.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces audit_logs immutability at PostgreSQL trigger level', async () => {
    const loginRes = await request(ctx.app).post('/api/v1/auth/login').send({
      identifier: userEmail,
      password: strongPass,
    });
    expect(loginRes.status).toBe(200);

    const log = await ctx.prisma.auditLog.findFirst();
    expect(log).toBeTruthy();

    await expect(
      ctx.prisma.$executeRaw`
        UPDATE audit_logs SET action = 'TAMPERED' WHERE id = ${log!.id}::uuid
      `
    ).rejects.toThrow(/immutable/i);

    await expect(
      ctx.prisma.$executeRaw`
        DELETE FROM audit_logs WHERE id = ${log!.id}::uuid
      `
    ).rejects.toThrow(/immutable/i);
  });
});
