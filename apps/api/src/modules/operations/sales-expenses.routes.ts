import { Router } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  createExpenseSchema,
  createManualSaleSchema,
  financialReportQuerySchema,
  paginationQuerySchema,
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
      const todayStr = new Date().toISOString().slice(0, 10);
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

      const [inventoryItems, attendanceRows, salesRows] = await Promise.all([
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

      const ordersCount = salesRows.reduce((sum, r) => sum + r.orderCount, 0);

      let salesToday: string | null = null;
      let expensesToday: string | null = null;
      let netProfitEstimate: string | null = null;

      if (hasFinancialAccess) {
        const dailyReport = await computeBranchFinancialReport(
          prisma,
          restaurantId,
          branchId,
          { period: 'DAILY', date: todayStr }
        );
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
        pendingOrdersCount: 0,
        inventoryAlertsCount,
        attendanceToday,
      });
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
