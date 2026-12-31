import { randomUUID } from 'node:crypto';
import type { AttendanceStatus, SalaryType } from '@prisma/client';
import type { PayrollPreviewDto } from '@restora/shared-types';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { createTestContext, type TestContext } from './helpers/test-harness.js';

const PASSWORD = 'Payroll@2026Strong!';
let ctx: TestContext;
let restaurantId: string;
const branch: Record<string, string> = {};
const token: Record<string, string> = {};
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

const base = (b = 'dhruv') => `/api/v1/restaurants/${restaurantId}/branches/${branch[b]}`;
const get = (query: string, as = 'dhruv', b = 'dhruv') =>
  request(ctx.app).get(`${base(b)}/payroll-preview?${query}`).set('Authorization', `Bearer ${token[as]}`);
const post = (path: string, body: object = {}) =>
  request(ctx.app).post(`${base()}${path}`).set('Authorization', `Bearer ${token.dhruv}`).send(body);
const june = (more = '') => get(`periodStart=2026-06-01&periodEnd=2026-06-30${more}`);
const pick = (p: PayrollPreviewDto, name: string) => p.entries.find((e) => e.fullName === name)!;

async function staff(
  fullName: string, salaryType: SalaryType, rate: number,
  marks: Array<[string, AttendanceStatus, number?]> = [], joined = '2026-01-01', b = 'dhruv'
) {
  const s = await ctx.prisma.staffProfile.create({
    data: {
      restaurantId, branchId: branch[b]!, employeeCode: randomUUID().slice(0, 8), fullName,
      designation: 'Cook', joiningDate: day(joined), salaryType, baseSalaryRate: rate,
    },
  });
  await ctx.prisma.attendanceRecord.createMany({
    data: marks.map(([d, status, overtimeMinutes = 0]) => ({
      restaurantId, branchId: branch[b]!, staffProfileId: s.id, attendanceDate: day(d), status, overtimeMinutes,
    })),
  });
  return s.id;
}

beforeAll(async () => {
  ctx = await createTestContext();
  restaurantId = (
    await ctx.prisma.restaurant.create({ data: { name: 'PEC', slug: 'pec', code: 'PEC' } })
  ).id;
  const role = await ctx.prisma.role.findFirstOrThrow({ where: { code: 'BRANCH_OWNER' } });
  const passwordHash = await hashPassword(PASSWORD);
  for (const name of ['dhruv', 'nitin']) {
    branch[name] = (
      await ctx.prisma.branch.create({
        data: {
          restaurantId, name, slug: name, code: name.toUpperCase(), addressLine1: '1 Road',
          city: 'Ahmedabad', state: 'Gujarat', postalCode: '380001', latitude: 23, longitude: 72,
          phone: '9000000000',
        },
      })
    ).id;
    const user = await ctx.prisma.user.create({
      data: { fullName: name, email: `${name}@pay.local`, passwordHash },
    });
    await ctx.prisma.userBranchAssignment.create({
      data: { userId: user.id, restaurantId, branchId: branch[name]!, roleId: role.id, isOwner: true },
    });
    token[name] = (
      await request(ctx.app)
        .post('/api/v1/auth/login')
        .send({ identifier: `${name}@pay.local`, password: PASSWORD, clientPlatform: 'ADMIN_WEB' })
        .expect(200)
    ).body.data.accessToken;
  }

  // June has 30 days, so 24000 a month = 800 a day = 100 an hour
  await staff('Monthly', 'MONTHLY', 24000, [
    ['2026-06-01', 'PRESENT', 90], ['2026-06-02', 'ABSENT'], ['2026-06-03', 'HALF_DAY'],
    ['2026-06-04', 'LEAVE'], ['2026-05-31', 'ABSENT', 600], ['2026-07-01', 'ABSENT', 600],
  ]);
  await staff('Joiner', 'MONTHLY', 24000, [], '2026-06-16');
  await staff('Daily', 'DAILY', 600, [
    ['2026-06-01', 'PRESENT', 60], ['2026-06-02', 'HALF_DAY'], ['2026-06-03', 'ABSENT'], ['2026-06-04', 'LEAVE'],
  ]);
  await staff('Hourly', 'HOURLY', 90, [['2026-06-01', 'PRESENT', 30], ['2026-06-02', 'HALF_DAY']]);
  await staff('Future', 'MONTHLY', 24000, [], '2026-07-01');
  const left = await staff('Left', 'MONTHLY', 24000, [['2026-06-01', 'PRESENT'], ['2026-06-02', 'ABSENT']]);
  const gone = await staff('Gone', 'MONTHLY', 24000);
  await ctx.prisma.staffProfile.updateMany({
    where: { id: { in: [left, gone] } }, data: { employmentStatus: 'TERMINATED' },
  });
  await staff('Nitin cook', 'MONTHLY', 30000, [], '2026-01-01', 'nitin');
  const moved = await staff('Mover', 'MONTHLY', 24000);
  await request(ctx.app)
    .post(`${base()}/staff/${moved}/transfer`)
    .set('Authorization', `Bearer ${token.dhruv}`)
    .send({ toBranchId: branch.nitin, effectiveDate: '2026-06-21' });
  // Set directly so the test does not depend on who may transfer staff
  await ctx.prisma.staffProfile.update({ where: { id: moved }, data: { branchId: branch.nitin! } });
  if ((await ctx.prisma.staffTransferHistory.count()) === 0) {
    await ctx.prisma.staffTransferHistory.create({
      data: {
        restaurantId, staffProfileId: moved, fromBranchId: branch.dhruv!, toBranchId: branch.nitin!,
        effectiveDate: day('2026-06-21'),
      },
    });
  }
});

afterAll(async () => {
  await ctx.prisma.$disconnect();
});

it('works out pay for every salary type', async () => {
  const p = (await june().expect(200)).body.data as PayrollPreviewDto;
  expect(p.entries.map((e) => e.fullName)).toEqual(['Daily', 'Hourly', 'Joiner', 'Left', 'Monthly']);
  expect(p.existingRun).toBeNull();

  expect(pick(p, 'Monthly')).toMatchObject({
    days: { present: 1, halfDay: 1, absent: 1, leave: 1, unmarked: 26 },
    overtimeMinutes: 90, baseSalary: '24000.00', deductions: '1200.00', overtimePay: '150.00', include: true,
  });
  expect(pick(p, 'Monthly').warnings).toEqual(['26 days have no attendance — counted as paid days.']);
  expect(pick(p, 'Joiner')).toMatchObject({ baseSalary: '12000.00', deductions: '0.00' });
  expect(pick(p, 'Daily')).toMatchObject({ baseSalary: '900.00', deductions: '0.00', overtimePay: '75.00' });
  expect(pick(p, 'Hourly')).toMatchObject({ baseSalary: '1080.00', overtimePay: '45.00' });
  expect(pick(p, 'Left')).toMatchObject({ baseSalary: '1600.00', deductions: '800.00', include: false });

  const double = (await june('&overtimeMultiplier=2').expect(200)).body.data as PayrollPreviewDto;
  expect(pick(double, 'Monthly')).toMatchObject({ overtimePay: '300.00', baseSalary: '24000.00' });
});

it('uses each month\'s own length and rounds only at the end', async () => {
  const feb = (await get('periodStart=2026-02-01&periodEnd=2026-03-31').expect(200)).body.data;
  expect(pick(feb, 'Monthly').baseSalary).toBe('48000.00');
  const third = (await get('periodStart=2026-03-01&periodEnd=2026-03-10').expect(200)).body.data;
  expect(pick(third, 'Monthly').baseSalary).toBe('7741.94'); // 24000 * 10 / 31
});

it('splits a transferred employee and keeps branches apart', async () => {
  const nitin = (
    await get('periodStart=2026-06-01&periodEnd=2026-06-30', 'nitin', 'nitin').expect(200)
  ).body.data as PayrollPreviewDto;
  expect(nitin.entries.map((e) => e.fullName)).toEqual(['Mover', 'Nitin cook']);
  expect(pick(nitin, 'Mover').baseSalary).toBe('8000.00'); // 21 to 30 June
  expect((await june()).body.data.movedToOtherBranch).toEqual(['Mover']);

  await get('periodStart=2026-06-01&periodEnd=2026-06-30', 'nitin', 'dhruv').expect(403);
  await get('periodStart=2026-06-01&periodEnd=2026-06-30', 'dhruv', 'nitin').expect(403);
});

it('rejects bad periods and overtime rates', async () => {
  for (const q of [
    'periodStart=2026-06-30&periodEnd=2026-06-01', 'periodStart=2026-01-01&periodEnd=2026-12-31',
    'periodStart=2026-06-01', 'periodStart=2026-06-01&periodEnd=2026-06-30&overtimeMultiplier=0',
  ]) {
    const res = await get(q);
    expect([400, 422], q).toContain(res.status);
  }
});

it('replaces a draft only when asked, and never a finalized run', async () => {
  const before = await ctx.prisma.payrollRun.count();
  const p = (await june()).body.data as PayrollPreviewDto;
  expect(await ctx.prisma.payrollRun.count()).toBe(before); // looking saves nothing
  const line = (name: string, extra = {}) => {
    const e = pick(p, name);
    return {
      staffProfileId: e.staffProfileId, baseSalary: Number(e.baseSalary),
      overtimePay: Number(e.overtimePay), deductions: Number(e.deductions), ...extra,
    };
  };
  const dates = { periodStart: '2026-06-01', periodEnd: '2026-06-30' };

  const run = (
    await post('/payroll-runs', {
      ...dates, entries: [line('Monthly', { bonuses: 500, advancesDeducted: 2000 }), line('Daily')],
    }).expect(201)
  ).body.data;
  expect(Number(run.totalNet)).toBe(22425); // 24000+150+500-2000-1200 + 975

  await post('/payroll-runs', { ...dates, entries: [line('Daily')] }).expect(409);
  await post('/payroll-runs', {
    ...dates, periodEnd: '2026-06-29', replaceDraftRunId: run.id, entries: [line('Daily')],
  }).expect(409);
  expect(await ctx.prisma.payrollEntry.count({ where: { payrollRunId: run.id } })).toBe(2);

  const again = (await june()).body.data as PayrollPreviewDto;
  expect(again.existingRun).toMatchObject({ id: run.id, status: 'DRAFT', totalNet: '22425.00' });
  expect(pick(again, 'Monthly')).toMatchObject({ bonuses: '500.00', advancesDeducted: '2000.00', include: true });
  const overlap = (await get('periodStart=2026-06-15&periodEnd=2026-07-14')).body.data;
  expect(pick(overlap, 'Monthly').include).toBe(false);
  expect(pick(overlap, 'Joiner').include).toBe(true);

  const replaced = (
    await post('/payroll-runs', { ...dates, replaceDraftRunId: run.id, entries: [line('Hourly')] }).expect(201)
  ).body.data;
  expect(replaced.id).toBe(run.id);
  expect(Number(replaced.totalNet)).toBe(1125);
  expect(replaced.entries).toHaveLength(1);
  expect(
    (await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'PAYROLL_DRAFT_REPLACED' } })).beforeJson
  ).toMatchObject({ totalNet: '22425.00' });

  await post(`/payroll-runs/${run.id}/finalize`).expect(200);
  await post('/payroll-runs', { ...dates, replaceDraftRunId: run.id, entries: [line('Daily')] }).expect(409);
  const kept = await ctx.prisma.payrollRun.findUniqueOrThrow({ where: { id: run.id }, include: { entries: true } });
  expect(kept).toMatchObject({ status: 'FINALIZED' });
  expect(kept.totalNet.toFixed(2)).toBe('1125.00');
  expect(kept.entries).toHaveLength(1);
});
