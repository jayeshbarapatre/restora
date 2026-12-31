import { Router } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  createPayrollRunSchema,
  createStaffProfileSchema,
  markAttendanceSchema,
  payrollPreviewQuerySchema,
  recordPayrollPaymentSchema,
  transferStaffSchema,
  updateStaffProfileSchema,
  uuidSchema,
} from '@restora/shared-validation';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../common/errors.js';
import {
  asyncHandler,
  extractRequestMeta,
  getRouteParam,
  sendSuccess,
} from '../../common/http.js';
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';
import { validateRequest } from '../../middleware/validate.js';
import { writeAuditLog } from '../audit-logs/audit.service.js';
import { buildPayrollPreview } from './payroll-calculation.service.js';

const branchParamsSchema = z.object({
  restaurantId: uuidSchema,
  branchId: uuidSchema,
});

const staffParamsSchema = branchParamsSchema.extend({ staffId: uuidSchema });
const runParamsSchema = branchParamsSchema.extend({ runId: uuidSchema });
const entryParamsSchema = branchParamsSchema.extend({ entryId: uuidSchema });

export function createHrPayrollRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();
  router.use(authMiddleware.requireAuth);

  // Staff Profiles
  router.get(
    '/:restaurantId/branches/:branchId/staff',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('staff:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const staff = await prisma.staffProfile.findMany({
        where: { restaurantId, branchId },
        orderBy: { fullName: 'asc' },
        include: {
          transfers: {
            orderBy: { createdAt: 'desc' },
            take: 5,
            include: {
              fromBranch: { select: { id: true, name: true } },
              toBranch: { select: { id: true, name: true } },
            },
          },
        },
      });
      sendSuccess(res, 200, staff);
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/staff',
    validateRequest({
      params: branchParamsSchema,
      body: createStaffProfileSchema,
    }),
    authMiddleware.requireBranchPermission('staff:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const created = await prisma.$transaction(async (tx) => {
        const profile = await tx.staffProfile.create({
          data: {
            restaurantId,
            branchId,
            employeeCode: req.body.employeeCode,
            fullName: req.body.fullName,
            phone: req.body.phone ?? null,
            designation: req.body.designation,
            joiningDate: new Date(`${req.body.joiningDate}T00:00:00.000Z`),
            salaryType: req.body.salaryType,
            baseSalaryRate: new Prisma.Decimal(req.body.baseSalaryRate),
          },
        });
        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'STAFF_PROFILE_CREATED',
          entityType: 'staff_profile',
          entityId: profile.id,
          afterJson: {
            employeeCode: profile.employeeCode,
            fullName: profile.fullName,
            designation: profile.designation,
          },
          ...meta,
        });
        return profile;
      });

      sendSuccess(res, 201, created);
    })
  );

  router.patch(
    '/:restaurantId/branches/:branchId/staff/:staffId',
    validateRequest({
      params: staffParamsSchema,
      body: updateStaffProfileSchema,
    }),
    authMiddleware.requireBranchPermission('staff:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const staffId = getRouteParam(req, 'staffId');
      const meta = extractRequestMeta(req);

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.staffProfile.findFirst({
          where: { id: staffId, restaurantId, branchId },
        });
        if (!existing) throw new NotFoundError('Staff profile not found');

        const next = await tx.staffProfile.update({
          where: { id: staffId },
          data: {
            ...(req.body.fullName !== undefined ? { fullName: req.body.fullName } : {}),
            ...(req.body.phone !== undefined ? { phone: req.body.phone } : {}),
            ...(req.body.designation !== undefined
              ? { designation: req.body.designation }
              : {}),
            ...(req.body.salaryType !== undefined
              ? { salaryType: req.body.salaryType }
              : {}),
            ...(req.body.baseSalaryRate !== undefined
              ? { baseSalaryRate: new Prisma.Decimal(req.body.baseSalaryRate) }
              : {}),
            ...(req.body.employmentStatus !== undefined
              ? { employmentStatus: req.body.employmentStatus }
              : {}),
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'STAFF_PROFILE_UPDATED',
          entityType: 'staff_profile',
          entityId: staffId,
          afterJson: { employmentStatus: next.employmentStatus, designation: next.designation },
          ...meta,
        });
        return next;
      });

      sendSuccess(res, 200, updated);
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/staff/:staffId/transfer',
    validateRequest({
      params: staffParamsSchema,
      body: transferStaffSchema,
    }),
    authMiddleware.requireBranchPermission('staff:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const staffId = getRouteParam(req, 'staffId');
      const meta = extractRequestMeta(req);

      if (req.body.toBranchId === branchId) {
        throw new ConflictError('CONFLICT', 'Destination branch must differ from current branch');
      }

      const transfer = await prisma.$transaction(async (tx) => {
        const staff = await tx.staffProfile.findFirst({
          where: { id: staffId, restaurantId, branchId },
        });
        if (!staff) throw new NotFoundError('Staff profile not found in this branch');

        const destBranch = await tx.branch.findFirst({
          where: { id: req.body.toBranchId, restaurantId },
        });
        if (!destBranch) throw new NotFoundError('Destination branch not found in restaurant');

        await tx.staffProfile.update({
          where: { id: staffId },
          data: { branchId: req.body.toBranchId },
        });

        const history = await tx.staffTransferHistory.create({
          data: {
            restaurantId,
            staffProfileId: staffId,
            fromBranchId: branchId,
            toBranchId: req.body.toBranchId,
            effectiveDate: new Date(`${req.body.effectiveDate}T00:00:00.000Z`),
            reason: req.body.reason ?? null,
            transferredByUserId: req.auth!.user.id,
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'STAFF_TRANSFERRED',
          entityType: 'staff_profile',
          entityId: staffId,
          afterJson: { fromBranchId: branchId, toBranchId: req.body.toBranchId },
          ...meta,
        });

        return history;
      });

      sendSuccess(res, 201, transfer);
    })
  );

  // Attendance
  router.get(
    '/:restaurantId/branches/:branchId/attendance',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('attendance:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const dateStr =
        typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
          ? req.query.date
          : new Date().toISOString().slice(0, 10);

      const records = await prisma.attendanceRecord.findMany({
        where: {
          restaurantId,
          branchId,
          attendanceDate: new Date(`${dateStr}T00:00:00.000Z`),
        },
        include: {
          staffProfile: {
            select: { id: true, employeeCode: true, fullName: true, designation: true },
          },
        },
        orderBy: { staffProfile: { fullName: 'asc' } },
      });

      sendSuccess(res, 200, records);
    })
  );

  router.put(
    '/:restaurantId/branches/:branchId/attendance',
    validateRequest({
      params: branchParamsSchema,
      body: markAttendanceSchema,
    }),
    authMiddleware.requireBranchPermission('attendance:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);
      const attendanceDate = new Date(`${req.body.attendanceDate}T00:00:00.000Z`);

      const record = await prisma.$transaction(async (tx) => {
        const staff = await tx.staffProfile.findFirst({
          where: { id: req.body.staffProfileId, restaurantId, branchId },
        });
        if (!staff) throw new NotFoundError('Staff member not found in branch');

        const where = {
          branchId_staffProfileId_attendanceDate: {
            branchId,
            staffProfileId: req.body.staffProfileId,
            attendanceDate,
          },
        };
        const before = await tx.attendanceRecord.findUnique({ where });
        const upserted = await tx.attendanceRecord.upsert({
          where,
          // Prisma skips undefined fields, so changing only the status keeps overtime and notes
          update: {
            status: req.body.status,
            overtimeMinutes: req.body.overtimeMinutes,
            notes: req.body.notes,
            markedByUserId: req.auth!.user.id,
          },
          create: {
            restaurantId,
            branchId,
            staffProfileId: req.body.staffProfileId,
            attendanceDate,
            status: req.body.status,
            overtimeMinutes: req.body.overtimeMinutes ?? 0,
            notes: req.body.notes ?? null,
            markedByUserId: req.auth!.user.id,
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'ATTENDANCE_MARKED',
          entityType: 'attendance_record',
          entityId: upserted.id,
          beforeJson: before
            ? { status: before.status, overtimeMinutes: before.overtimeMinutes }
            : undefined,
          afterJson: {
            staffProfileId: req.body.staffProfileId,
            date: req.body.attendanceDate,
            status: upserted.status,
            overtimeMinutes: upserted.overtimeMinutes,
          },
          ...meta,
        });

        return upserted;
      });

      sendSuccess(res, 200, record);
    })
  );

  // Payroll (Strictly single-branch financial)
  router.get(
    '/:restaurantId/branches/:branchId/payroll-runs',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('payroll:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const runs = await prisma.payrollRun.findMany({
        where: { restaurantId, branchId },
        orderBy: { periodStart: 'desc' },
        include: {
          entries: {
            include: {
              staffProfile: {
                select: { id: true, employeeCode: true, fullName: true, designation: true },
              },
              payments: { orderBy: { paymentDate: 'desc' } },
            },
          },
        },
      });
      sendSuccess(res, 200, runs);
    })
  );

  // Pay worked out from attendance and overtime. Saves nothing.
  router.get(
    '/:restaurantId/branches/:branchId/payroll-preview',
    validateRequest({ params: branchParamsSchema, query: payrollPreviewQuerySchema }),
    authMiddleware.requireBranchPermission('payroll:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const period = payrollPreviewQuerySchema.parse(req.query);
      const days =
        (Date.parse(period.periodEnd) - Date.parse(period.periodStart)) / 86_400_000 + 1;
      if (!(days >= 1)) throw new ValidationError('Period start cannot be after period end');
      if (days > 92) throw new ValidationError('Choose a period of 3 months or less');
      const preview = await buildPayrollPreview(
        prisma,
        {
          restaurantId: getRouteParam(req, 'restaurantId'),
          branchId: getRouteParam(req, 'branchId'),
        },
        period
      );
      sendSuccess(res, 200, preview);
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/payroll-runs',
    validateRequest({
      params: branchParamsSchema,
      body: createPayrollRunSchema,
    }),
    authMiddleware.requireBranchPermission('payroll:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      if (req.body.periodStart > req.body.periodEnd) {
        throw new ValidationError('periodStart cannot be after periodEnd');
      }

      const createdRun = await prisma.$transaction(async (tx) => {
        const staffIds = req.body.entries.map(
          (e: { staffProfileId: string }) => e.staffProfileId
        );
        const branchStaff = await tx.staffProfile.findMany({
          where: { restaurantId, branchId, id: { in: staffIds } },
          select: { id: true },
        });
        if (branchStaff.length !== new Set(staffIds).size) {
          throw new NotFoundError('One or more staff profiles do not belong to this branch');
        }

        let totalGross = new Prisma.Decimal(0);
        let totalNet = new Prisma.Decimal(0);

        const computedEntries = req.body.entries.map(
          (e: {
            staffProfileId: string;
            baseSalary: number;
            overtimePay: number;
            bonuses: number;
            advancesDeducted: number;
            deductions: number;
          }) => {
            const base = new Prisma.Decimal(e.baseSalary);
            const ot = new Prisma.Decimal(e.overtimePay);
            const bonus = new Prisma.Decimal(e.bonuses);
            const adv = new Prisma.Decimal(e.advancesDeducted);
            const ded = new Prisma.Decimal(e.deductions);
            const gross = base.plus(ot).plus(bonus);
            const net = gross.minus(adv).minus(ded);
            if (net.lt(0)) {
              throw new ValidationError('Net payroll amount cannot be negative');
            }
            totalGross = totalGross.plus(gross);
            totalNet = totalNet.plus(net);
            return {
              restaurantId,
              branchId,
              staffProfileId: e.staffProfileId,
              baseSalary: base,
              overtimePay: ot,
              bonuses: bonus,
              advancesDeducted: adv,
              deductions: ded,
              netPay: net,
              outstandingAmount: net,
            };
          }
        );

        const periodStart = new Date(`${req.body.periodStart}T00:00:00.000Z`);
        const periodEnd = new Date(`${req.body.periodEnd}T00:00:00.000Z`);
        const replaceId: string | undefined = req.body.replaceDraftRunId;
        const existing = await tx.payrollRun.findFirst({
          where: { restaurantId, branchId, periodStart, periodEnd },
        });
        if (existing && existing.id !== replaceId) {
          throw new ConflictError('CONFLICT', 'A payroll run for these dates already exists');
        }
        if (replaceId) {
          // The status condition also stops a run that was finalized a moment ago.
          const { count } = await tx.payrollRun.updateMany({
            where: { id: existing?.id ?? replaceId, restaurantId, branchId, periodStart, periodEnd, status: 'DRAFT' },
            data: { totalGross, totalNet },
          });
          if (count !== 1) {
            throw new ConflictError('CONFLICT', 'Only a draft for the same dates can be replaced');
          }
          await tx.payrollEntry.deleteMany({ where: { payrollRunId: replaceId } });
          const replaced = await tx.payrollRun.update({
            where: { id: replaceId },
            data: { entries: { create: computedEntries } },
            include: { entries: true },
          });
          await writeAuditLog(tx, {
            restaurantId,
            branchId,
            actorUserId: req.auth!.user.id,
            action: 'PAYROLL_DRAFT_REPLACED',
            entityType: 'payroll_run',
            entityId: replaceId,
            beforeJson: { totalNet: existing!.totalNet.toFixed(2) },
            afterJson: { totalNet: totalNet.toFixed(2) },
            ...meta,
          });
          return replaced;
        }

        const run = await tx.payrollRun.create({
          data: {
            restaurantId,
            branchId,
            periodStart,
            periodEnd,
            totalGross,
            totalNet,
            entries: { create: computedEntries },
          },
          include: { entries: true },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'PAYROLL_RUN_CREATED',
          entityType: 'payroll_run',
          entityId: run.id,
          afterJson: { totalNet: totalNet.toFixed(2) },
          ...meta,
        });

        return run;
      });

      sendSuccess(res, 201, createdRun);
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/payroll-runs/:runId/finalize',
    validateRequest({ params: runParamsSchema }),
    authMiddleware.requireBranchPermission('payroll:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const runId = getRouteParam(req, 'runId');
      const meta = extractRequestMeta(req);

      const finalized = await prisma.$transaction(async (tx) => {
        const existing = await tx.payrollRun.findFirst({
          where: { id: runId, restaurantId, branchId },
        });
        if (!existing) throw new NotFoundError('Payroll run not found');
        if (existing.status !== 'DRAFT') {
          throw new ConflictError('CONFLICT', 'Payroll run is already finalized');
        }

        const updated = await tx.payrollRun.update({
          where: { id: runId },
          data: {
            status: 'FINALIZED',
            finalizedByUserId: req.auth!.user.id,
            finalizedAt: new Date(),
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'PAYROLL_RUN_FINALIZED',
          entityType: 'payroll_run',
          entityId: runId,
          afterJson: { totalNet: updated.totalNet.toString() },
          ...meta,
        });

        return updated;
      });

      sendSuccess(res, 200, finalized);
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/payroll-entries/:entryId/payments',
    validateRequest({
      params: entryParamsSchema,
      body: recordPayrollPaymentSchema,
    }),
    authMiddleware.requireBranchPermission('payroll:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const entryId = getRouteParam(req, 'entryId');
      const meta = extractRequestMeta(req);

      const result = await prisma.$transaction(async (tx) => {
        const entry = await tx.payrollEntry.findFirst({
          where: { id: entryId, restaurantId, branchId },
          include: { payrollRun: true },
        });
        if (!entry) throw new NotFoundError('Payroll entry not found');
        if (entry.payrollRun.status === 'DRAFT') {
          throw new ConflictError('CONFLICT', 'Finalize the payroll run before recording payments');
        }

        const payAmt = new Prisma.Decimal(req.body.amount);
        if (payAmt.gt(entry.outstandingAmount)) {
          throw new ValidationError('Payment amount exceeds remaining outstanding balance');
        }

        const payment = await tx.payrollPayment.create({
          data: {
            restaurantId,
            branchId,
            payrollEntryId: entryId,
            amount: payAmt,
            paymentDate: new Date(`${req.body.paymentDate}T00:00:00.000Z`),
            paymentMethod: req.body.paymentMethod,
            isAdvance: req.body.isAdvance,
            notes: req.body.notes ?? null,
            recordedByUserId: req.auth!.user.id,
          },
        });

        const nextPaid = entry.paidAmount.plus(payAmt);
        const nextOutstanding = entry.netPay.minus(nextPaid);
        const nextStatus = nextOutstanding.eq(0) ? 'PAID' : 'PARTIAL';

        const updatedEntry = await tx.payrollEntry.update({
          where: { id: entryId },
          data: {
            paidAmount: nextPaid,
            outstandingAmount: nextOutstanding,
            status: nextStatus,
          },
        });

        const unpaidCount = await tx.payrollEntry.count({
          where: { payrollRunId: entry.payrollRunId, status: { not: 'PAID' } },
        });
        if (unpaidCount === 0) {
          await tx.payrollRun.update({
            where: { id: entry.payrollRunId },
            data: { status: 'PAID' },
          });
        }

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'PAYROLL_PAYMENT_RECORDED',
          entityType: 'payroll_payment',
          entityId: payment.id,
          afterJson: {
            payrollEntryId: entryId,
            amount: payAmt.toFixed(2),
            outstanding: nextOutstanding.toFixed(2),
          },
          ...meta,
        });

        return { payment, entry: updatedEntry };
      });

      sendSuccess(res, 201, result);
    })
  );

  return router;
}
