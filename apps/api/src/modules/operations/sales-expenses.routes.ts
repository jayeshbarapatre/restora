import { Router } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { BranchMonthlyTargetProgress } from '@restora/shared-types';
import { z } from 'zod';
import {
  createExpenseSchema,
  createManualSaleSchema,
  financialReportQuerySchema,
  paginationQuerySchema,
  setSalesTargetSchema,
  uuidSchema,
} from '@restora/shared-validation';
import {
  asyncHandler,
  extractRequestMeta,
  getRouteParam,
  sendSuccess,
} from '../../common/http.js';
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';
import { validateRequest } from '../../middleware/validate.js';
import { writeAuditLog } from '../audit-logs/audit.service.js';
import { computeBranchFinancialReport } from './accounting.service.js';
import {
  countOnlineOrders,
  getRestaurantTimezone,
  localDateString,
} from './online-revenue.service.js';

const branchParamsSchema = z.object({
  restaurantId: uuidSchema,
  branchId: uuidSchema,
});

export function createSalesExpensesRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();
  router.use(authMiddleware.requireAuth);

  // Branch Dashboard: operational metrics always; financial estimates ONLY when caller has branch financial access
  router.get(
    '/:restaurantId/branches/:branchId/dashboard-metrics',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('restaurant.profile:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const timezone = await getRestaurantTimezone(prisma, restaurantId);
      const todayStr = localDateString(timezone);
      const todayDt = new Date(`${todayStr}T00:00:00.000Z`);

      const hasFinancialAccess =
        req.auth!.assignments.some(
          (a) =>
            a.restaurantId === restaurantId &&
            a.branchId === branchId &&
            (a.permissions.has('daily_sales:read_close') ||
              a.permissions.has('financial.pnl:read'))
        ) ||
        req.auth!.financialGrants.some(
          (g) => g.restaurantId === restaurantId && g.branchId === branchId
        );

      const [inventoryItems, attendanceRows, salesRows, onlineOrders] = await Promise.all([
        prisma.inventoryItem.findMany({
          where: { restaurantId, branchId, isActive: true },
          select: { currentStock: true, reorderLevel: true },
        }),
        prisma.attendanceRecord.findMany({
          where: { restaurantId, branchId, attendanceDate: todayDt },
          select: { status: true },
        }),
        prisma.manualSaleEntry.findMany({
          where: { restaurantId, branchId, saleDate: todayDt },
          select: { orderCount: true },
        }),
        countOnlineOrders(prisma, restaurantId, branchId, todayStr, timezone),
      ]);

      const inventoryAlertsCount = inventoryItems.filter((item) =>
        item.currentStock.lte(item.reorderLevel)
      ).length;

      const attendanceToday = {
        present: attendanceRows.filter((a) => a.status === 'PRESENT').length,
        halfDay: attendanceRows.filter((a) => a.status === 'HALF_DAY').length,
        absent: attendanceRows.filter((a) => a.status === 'ABSENT').length,
        leave: attendanceRows.filter((a) => a.status === 'LEAVE').length,
        totalMarked: attendanceRows.length,
      };

      const ordersCount =
        salesRows.reduce((sum, r) => sum + r.orderCount, 0) + onlineOrders.completedToday;

      let salesToday: string | null = null;
      let expensesToday: string | null = null;
      let netProfitEstimate: string | null = null;
      let monthlyTarget: BranchMonthlyTargetProgress | null = null;

      if (hasFinancialAccess) {
        const month = todayStr.slice(0, 7);
        const [dailyReport, monthlyReport, target] = await Promise.all([
          computeBranchFinancialReport(prisma, restaurantId, branchId, {
            period: 'DAILY',
            date: todayStr,
          }),
          computeBranchFinancialReport(prisma, restaurantId, branchId, {
            period: 'MONTHLY',
            date: todayStr,
          }),
          prisma.branchSalesTarget.findUnique({
            where: {
              branchId_monthStart: {
                branchId,
                monthStart: new Date(`${month}-01T00:00:00.000Z`),
              },
            },
          }),
        ]);
        monthlyTarget = {
          month,
          targetAmount: target?.targetAmount.toFixed(2) ?? null,
          achievedAmount: monthlyReport.netRevenue,
          remainingAmount: target
            ? Prisma.Decimal.max(
                0,
                target.targetAmount.minus(monthlyReport.netRevenue)
              ).toFixed(2)
            : null,
          // Includes today
          daysLeft:
            Number(monthlyReport.endDate.slice(8)) - Number(todayStr.slice(8)) + 1,
        };
        salesToday = dailyReport.netRevenue;
        const expensesSum = new Prisma.Decimal(dailyReport.rent)
          .plus(dailyReport.utilities)
          .plus(dailyReport.otherOperatingExpenses);
        expensesToday = expensesSum.toFixed(2);
        netProfitEstimate = dailyReport.netProfit;
      }

      sendSuccess(res, 200, {
        date: todayStr,
        financialAccess: hasFinancialAccess,
        salesToday,
        expensesToday,
        netProfitEstimate,
        ordersCount,
        pendingOrdersCount: onlineOrders.pending,
        onlineCompletedTodayCount: onlineOrders.completedToday,
        completedAwaitingPaymentCount: onlineOrders.completedAwaitingPayment,
        monthlyTarget,
        inventoryAlertsCount,
        attendanceToday,
      });
    })
  );

  // Monthly revenue target of one branch (creates or replaces the target for that month)
  router.put(
    '/:restaurantId/branches/:branchId/sales-target',
    validateRequest({ params: branchParamsSchema, body: setSalesTargetSchema }),
    authMiddleware.requireBranchPermission('financial.pnl:read', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const { month, targetAmount } = req.body as { month: string; targetAmount: number };
      const key = {
        branchId_monthStart: {
          branchId,
          monthStart: new Date(`${month}-01T00:00:00.000Z`),
        },
      };

      const saved = await prisma.$transaction(async (tx) => {
        const before = await tx.branchSalesTarget.findUnique({ where: key });
        const next = await tx.branchSalesTarget.upsert({
          where: key,
          update: { targetAmount, updatedByUserId: req.auth!.user.id },
          create: {
            restaurantId,
            branchId,
            monthStart: key.branchId_monthStart.monthStart,
            targetAmount,
            updatedByUserId: req.auth!.user.id,
          },
        });
        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'SALES_TARGET_SET',
          entityType: 'branch_sales_target',
          entityId: next.id,
          beforeJson: before
            ? { month, targetAmount: before.targetAmount.toFixed(2) }
            : undefined,
          afterJson: { month, targetAmount: next.targetAmount.toFixed(2) },
          ...extractRequestMeta(req),
        });
        return next;
      });

      sendSuccess(res, 200, { month, targetAmount: saved.targetAmount.toFixed(2) });
    })
  );

  // Manual Daily Sales
  router.get(
    '/:restaurantId/branches/:branchId/sales',
    validateRequest({
      params: branchParamsSchema,
      query: paginationQuerySchema,
    }),
    authMiddleware.requireBranchPermission('daily_sales:read_close', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const { page, limit } = req.query as unknown as {
        page: number;
        limit: number;
      };

      const [items, total] = await Promise.all([
        prisma.manualSaleEntry.findMany({
          where: { restaurantId, branchId },
          skip: (page - 1) * limit,
          take: limit,
          orderBy: [{ saleDate: 'desc' }, { createdAt: 'desc' }],
        }),
        prisma.manualSaleEntry.count({ where: { restaurantId, branchId } }),
      ]);

      sendSuccess(res, 200, items, {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/sales',
    validateRequest({
      params: branchParamsSchema,
      body: createManualSaleSchema,
    }),
    authMiddleware.requireBranchPermission('daily_sales:read_close', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const gross = new Prisma.Decimal(req.body.grossAmount);
      const discount = new Prisma.Decimal(req.body.discountAmount ?? 0);
      const refund = new Prisma.Decimal(req.body.refundAmount ?? 0);
      const net = gross.minus(discount).minus(refund);

      const created = await prisma.$transaction(async (tx) => {
        const entry = await tx.manualSaleEntry.create({
          data: {
            restaurantId,
            branchId,
            saleDate: new Date(`${req.body.saleDate}T00:00:00.000Z`),
            channel: req.body.channel,
            paymentMethod: req.body.paymentMethod,
            grossAmount: gross,
            discountAmount: discount,
            refundAmount: refund,
            netAmount: net,
            orderCount: req.body.orderCount,
            notes: req.body.notes ?? null,
            recordedByUserId: req.auth!.user.id,
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'MANUAL_SALE_RECORDED',
          entityType: 'manual_sale_entry',
          entityId: entry.id,
          afterJson: {
            saleDate: req.body.saleDate,
            channel: entry.channel,
            paymentMethod: entry.paymentMethod,
            netAmount: net.toFixed(2),
          },
          ...meta,
        });

        return entry;
      });

      sendSuccess(res, 201, created);
    })
  );

  // Expenses
  router.get(
    '/:restaurantId/branches/:branchId/expenses',
    validateRequest({
      params: branchParamsSchema,
      query: paginationQuerySchema,
    }),
    authMiddleware.requireBranchPermission('expense:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const { page, limit } = req.query as unknown as {
        page: number;
        limit: number;
      };

      const [items, total] = await Promise.all([
        prisma.expense.findMany({
          where: { restaurantId, branchId },
          skip: (page - 1) * limit,
          take: limit,
          orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
        }),
        prisma.expense.count({ where: { restaurantId, branchId } }),
      ]);

      sendSuccess(res, 200, items, {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/expenses',
    validateRequest({
      params: branchParamsSchema,
      body: createExpenseSchema,
    }),
    authMiddleware.requireBranchPermission('expense:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const created = await prisma.$transaction(async (tx) => {
        const entry = await tx.expense.create({
          data: {
            restaurantId,
            branchId,
            category: req.body.category,
            expenseDate: new Date(`${req.body.expenseDate}T00:00:00.000Z`),
            amount: new Prisma.Decimal(req.body.amount),
            paymentMethod: req.body.paymentMethod,
            vendorName: req.body.vendorName ?? null,
            notes: req.body.notes ?? null,
            receiptImageData: req.body.receiptImageData ?? null,
            recordedByUserId: req.auth!.user.id,
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'EXPENSE_RECORDED',
          entityType: 'expense',
          entityId: entry.id,
          afterJson: {
            category: entry.category,
            amount: entry.amount.toString(),
            expenseDate: req.body.expenseDate,
          },
          ...meta,
        });

        return entry;
      });

      sendSuccess(res, 201, created);
    })
  );

  // Single-Branch Financial Reports (Daily / Weekly / Monthly / Yearly / Custom)
  router.get(
    '/:restaurantId/branches/:branchId/financial-reports',
    validateRequest({
      params: branchParamsSchema,
      query: financialReportQuerySchema,
    }),
    authMiddleware.requireBranchPermission('financial.pnl:read', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const q = req.query as unknown as {
        period: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'CUSTOM';
        date?: string;
        startDate?: string;
        endDate?: string;
      };

      const report = await computeBranchFinancialReport(
        prisma,
        restaurantId,
        branchId,
        q
      );
      sendSuccess(res, 200, report);
    })
  );

  return router;
}
