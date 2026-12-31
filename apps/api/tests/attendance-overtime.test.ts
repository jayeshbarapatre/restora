import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { createTestContext, type TestContext } from './helpers/test-harness.js';

const PASSWORD = 'Attendance@2026!';
const DATE = '2026-03-10';
let ctx: TestContext;
let path: string;
let token: string;
let staffProfileId: string;

const mark = (body: Record<string, unknown>) =>
  request(ctx.app)
    .put(path)
    .set('Authorization', `Bearer ${token}`)
    .send({ staffProfileId, attendanceDate: DATE, ...body });

beforeAll(async () => {
  ctx = await createTestContext();
  const { id: restaurantId } = await ctx.prisma.restaurant.create({
    data: { name: 'PEC', slug: 'pec', code: 'PEC' },
  });
  const { id: branchId } = await ctx.prisma.branch.create({
    data: {
      restaurantId, name: 'Dhruv', slug: 'dhruv', code: 'DHRUV', addressLine1: '1 Road',
      city: 'Ahmedabad', state: 'Gujarat', postalCode: '380001', latitude: 23, longitude: 72,
      phone: '9000000000',
    },
  });
  const role = await ctx.prisma.role.findFirstOrThrow({ where: { code: 'BRANCH_OWNER' } });
  const user = await ctx.prisma.user.create({
    data: { fullName: 'Dhruv', email: 'dhruv@ot.local', passwordHash: await hashPassword(PASSWORD) },
  });
  await ctx.prisma.userBranchAssignment.create({
    data: { userId: user.id, restaurantId, branchId, roleId: role.id, isOwner: true },
  });
  staffProfileId = (
    await ctx.prisma.staffProfile.create({
      data: {
        restaurantId, branchId, employeeCode: 'E1', fullName: 'Ravi', designation: 'Cook',
        joiningDate: new Date('2026-01-01'), salaryType: 'MONTHLY', baseSalaryRate: 22000,
      },
    })
  ).id;
  path = `/api/v1/restaurants/${restaurantId}/branches/${branchId}/attendance`;
  token = (
    await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'dhruv@ot.local', password: PASSWORD, clientPlatform: 'ADMIN_WEB' })
      .expect(200)
  ).body.data.accessToken;
});

afterAll(async () => {
  await ctx.prisma.$disconnect();
});

it('keeps overtime and notes when only the status changes, and clears them only when asked', async () => {
  expect((await mark({ status: 'PRESENT' }).expect(200)).body.data.overtimeMinutes).toBe(0);
  await mark({ status: 'PRESENT', overtimeMinutes: 90, notes: 'Late event' }).expect(200);

  for (const status of ['PRESENT', 'ABSENT', 'HALF_DAY']) {
    expect((await mark({ status }).expect(200)).body.data).toMatchObject({
      status, overtimeMinutes: 90, notes: 'Late event',
    });
  }
  expect((await mark({ status: 'PRESENT', overtimeMinutes: 0 }).expect(200)).body.data).toMatchObject({
    overtimeMinutes: 0, notes: 'Late event',
  });
  expect(await ctx.prisma.attendanceRecord.count()).toBe(1);

  const last = await ctx.prisma.auditLog.findFirstOrThrow({
    where: { action: 'ATTENDANCE_MARKED' },
    orderBy: { createdAt: 'desc' },
  });
  expect(last.beforeJson).toMatchObject({ status: 'HALF_DAY', overtimeMinutes: 90 });
  expect(last.afterJson).toMatchObject({ status: 'PRESENT', overtimeMinutes: 0 });
});

it.each([-1, 721, 1.5])('rejects %s overtime minutes', async (overtimeMinutes) => {
  await mark({ status: 'PRESENT', overtimeMinutes }).expect(400);
});
