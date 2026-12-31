import { Prisma, type AttendanceStatus, type PrismaClient } from '@prisma/client';
import type { PayrollPreviewDto, PayrollPreviewEntryDto } from '@restora/shared-types';

export const HOURS_PER_DAY = 8;
const DAY_MS = 86_400_000;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const daysInMonth = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();

export interface PayCalculationInput {
  salaryType: 'MONTHLY' | 'DAILY' | 'HOURLY';
  rate: Prisma.Decimal;
  /** First and last day the employee can be paid for, inclusive (UTC midnight). */
  from: Date;
  to: Date;
  /** Pay only for days that were marked (used for people who have left the job). */
  markedDaysOnly?: boolean;
  overtimeMultiplier: number;
  records: Array<{ attendanceDate: Date; status: AttendanceStatus; overtimeMinutes: number }>;
}

/**
 * MONTHLY: salary / days in that month for every day in the range; absent loses 1 day,
 * half day loses 0.5, leave is paid, unmarked days are paid (and reported).
 * DAILY / HOURLY (8 hours): only present and half days are paid.
 * Rounding happens once, at the end.
 */
export function calculatePay(input: PayCalculationInput) {
  const byDate = new Map(input.records.map((r) => [ymd(r.attendanceDate), r]));
  const days = { present: 0, halfDay: 0, absent: 0, leave: 0, unmarked: 0 };
  let base = new Prisma.Decimal(0);
  let deduction = new Prisma.Decimal(0);
  let overtime = new Prisma.Decimal(0);
  let overtimeMinutes = 0;

  for (let t = input.from.getTime(); t <= input.to.getTime(); t += DAY_MS) {
    const day = new Date(t);
    const record = byDate.get(ymd(day));
    if (!record) days.unmarked += 1;
    else if (record.status === 'PRESENT') days.present += 1;
    else if (record.status === 'HALF_DAY') days.halfDay += 1;
    else if (record.status === 'ABSENT') days.absent += 1;
    else days.leave += 1;

    const dayRate =
      input.salaryType === 'MONTHLY'
        ? input.rate.div(daysInMonth(day))
        : input.salaryType === 'DAILY'
          ? input.rate
          : input.rate.times(HOURS_PER_DAY);

    if (input.salaryType === 'MONTHLY') {
      if (record || !input.markedDaysOnly) base = base.plus(dayRate);
      if (record?.status === 'ABSENT') deduction = deduction.plus(dayRate);
      if (record?.status === 'HALF_DAY') deduction = deduction.plus(dayRate.div(2));
    } else if (record?.status === 'PRESENT') {
      base = base.plus(dayRate);
    } else if (record?.status === 'HALF_DAY') {
      base = base.plus(dayRate.div(2));
    }

    if (record?.overtimeMinutes) {
      overtimeMinutes += record.overtimeMinutes;
      overtime = overtime.plus(
        dayRate
          .div(HOURS_PER_DAY)
          .times(record.overtimeMinutes)
          .div(60)
          .times(input.overtimeMultiplier)
      );
    }
  }

  return {
    days,
    overtimeMinutes,
    baseSalary: base.toDecimalPlaces(2),
    deductions: deduction.toDecimalPlaces(2),
    overtimePay: overtime.toDecimalPlaces(2),
  };
}

export async function buildPayrollPreview(
  prisma: PrismaClient,
  scope: { restaurantId: string; branchId: string },
  period: { periodStart: string; periodEnd: string; overtimeMultiplier: number }
): Promise<PayrollPreviewDto> {
  const from = new Date(`${period.periodStart}T00:00:00.000Z`);
  const to = new Date(`${period.periodEnd}T00:00:00.000Z`);

  const [staff, runs, movedOut] = await Promise.all([
    prisma.staffProfile.findMany({
      where: { ...scope, joiningDate: { lte: to } },
      orderBy: { fullName: 'asc' },
      include: {
        attendanceRecords: { where: { ...scope, attendanceDate: { gte: from, lte: to } } },
        transfers: {
          where: { toBranchId: scope.branchId },
          orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
          take: 1,
        },
      },
    }),
    prisma.payrollRun.findMany({
      where: { ...scope, periodStart: { lte: to }, periodEnd: { gte: from } },
      include: { entries: true },
    }),
    prisma.staffTransferHistory.findMany({
      where: {
        restaurantId: scope.restaurantId,
        fromBranchId: scope.branchId,
        effectiveDate: { gte: from, lte: to },
        staffProfile: { branchId: { not: scope.branchId } },
      },
      select: { staffProfile: { select: { fullName: true } } },
    }),
  ]);

  const existingRun = runs.find(
    (r) => ymd(r.periodStart) === period.periodStart && ymd(r.periodEnd) === period.periodEnd
  );
  const otherRuns = runs.filter((r) => r !== existingRun);
  const zero = new Prisma.Decimal(0);

  const entries: PayrollPreviewEntryDto[] = [];
  for (const person of staff) {
    const terminated = person.employmentStatus === 'TERMINATED';
    const draftEntry =
      existingRun?.status === 'DRAFT'
        ? existingRun.entries.find((e) => e.staffProfileId === person.id)
        : undefined;
    if (terminated && person.attendanceRecords.length === 0 && !draftEntry) continue;

    const arrived = person.transfers[0]?.effectiveDate;
    const start = new Date(
      Math.max(from.getTime(), person.joiningDate.getTime(), arrived?.getTime() ?? 0)
    );
    if (start > to) continue;

    const pay = calculatePay({
      salaryType: person.salaryType,
      rate: person.baseSalaryRate,
      from: start,
      to,
      markedDaysOnly: terminated,
      overtimeMultiplier: period.overtimeMultiplier,
      records: person.attendanceRecords,
    });

    const paidIn = otherRuns.filter((r) => r.entries.some((e) => e.staffProfileId === person.id));
    const warnings: string[] = [];
    if (pay.days.unmarked > 0) {
      const n = `${pay.days.unmarked} ${pay.days.unmarked === 1 ? 'day has' : 'days have'} no attendance`;
      warnings.push(
        person.salaryType === 'MONTHLY' && !terminated
          ? `${n} — counted as paid days.`
          : `${n} — not paid.`
      );
    }
    if (start > from) warnings.push(`Pay counted from ${ymd(start)}, when they started here.`);
    if (person.attendanceRecords.some((r) => r.status === 'ABSENT' && r.overtimeMinutes > 0)) {
      warnings.push('Has overtime on a day marked absent.');
    }
    for (const r of paidIn) {
      warnings.push(`Already in the payroll for ${ymd(r.periodStart)} to ${ymd(r.periodEnd)}.`);
    }
    if (terminated) warnings.push('Has left the job. Only marked days are counted.');
    if (person.employmentStatus === 'ON_LEAVE') warnings.push('Is on long leave. Check the pay.');
    if (draftEntry?.deductions.gt(0)) {
      warnings.push(`The current draft has ₹${draftEntry.deductions.toFixed(2)} deductions.`);
    }

    entries.push({
      staffProfileId: person.id,
      employeeCode: person.employeeCode,
      fullName: person.fullName,
      designation: person.designation,
      salaryType: person.salaryType,
      baseSalaryRate: person.baseSalaryRate.toFixed(2),
      days: pay.days,
      overtimeMinutes: pay.overtimeMinutes,
      baseSalary: pay.baseSalary.toFixed(2),
      overtimePay: pay.overtimePay.toFixed(2),
      deductions: pay.deductions.toFixed(2),
      bonuses: (draftEntry?.bonuses ?? zero).toFixed(2),
      advancesDeducted: (draftEntry?.advancesDeducted ?? zero).toFixed(2),
      include: !terminated && person.employmentStatus !== 'ON_LEAVE' && paidIn.length === 0,
      warnings,
    });
  }

  return {
    ...period,
    hoursPerDay: HOURS_PER_DAY,
    existingRun: existingRun
      ? {
          id: existingRun.id,
          status: existingRun.status,
          totalNet: existingRun.totalNet.toFixed(2),
        }
      : null,
    movedToOtherBranch: [...new Set(movedOut.map((m) => m.staffProfile.fullName))],
    entries,
  };
}
