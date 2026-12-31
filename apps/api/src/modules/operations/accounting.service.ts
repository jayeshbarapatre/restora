import { Prisma, type PrismaClient } from '@prisma/client';
import type {
  FinancialReportSummary,
  InventoryUnit,
  ReportPeriod,
} from '@restora/shared-types';
import { ValidationError } from '../../common/errors.js';
import { computeOnlineRevenue } from './online-revenue.service.js';

export function convertUnitQuantity(
  qty: Prisma.Decimal,
  fromUnit: InventoryUnit,
  toUnit: InventoryUnit
): Prisma.Decimal {
  if (fromUnit === toUnit) return qty;
  if (fromUnit === 'G' && toUnit === 'KG') return qty.div(1000);
  if (fromUnit === 'KG' && toUnit === 'G') return qty.mul(1000);
  if (fromUnit === 'ML' && toUnit === 'L') return qty.div(1000);
  if (fromUnit === 'L' && toUnit === 'ML') return qty.mul(1000);
  throw new ValidationError(
    `Incompatible recipe unit conversion from ${fromUnit} to ${toUnit}`
  );
}

export function resolveReportDateRange(params: {
  period: ReportPeriod;
  date?: string;
  startDate?: string;
  endDate?: string;
}): { startDate: string; endDate: string } {
  const baseStr = params.date ?? new Date().toISOString().slice(0, 10);
  const base = new Date(`${baseStr}T00:00:00.000Z`);

  switch (params.period) {
    case 'DAILY':
      return { startDate: baseStr, endDate: baseStr };
    case 'WEEKLY': {
      const day = base.getUTCDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      const start = new Date(base);
      start.setUTCDate(base.getUTCDate() + diffToMonday);
      const end = new Date(start);
      end.setUTCDate(start.getUTCDate() + 6);
      return {
        startDate: start.toISOString().slice(0, 10),
        endDate: end.toISOString().slice(0, 10),
      };
    }
    case 'MONTHLY': {
      const y = base.getUTCFullYear();
      const m = base.getUTCMonth();
      const start = new Date(Date.UTC(y, m, 1));
      const end = new Date(Date.UTC(y, m + 1, 0));
      return {
        startDate: start.toISOString().slice(0, 10),
        endDate: end.toISOString().slice(0, 10),
      };
    }
    case 'YEARLY': {
      const y = base.getUTCFullYear();
      return {
        startDate: `${y}-01-01`,
        endDate: `${y}-12-31`,
      };
    }
    case 'CUSTOM': {
      if (!params.startDate || !params.endDate) {
        throw new ValidationError(
          'CUSTOM period requires both startDate and endDate'
        );
      }
      if (params.startDate > params.endDate) {
        throw new ValidationError('startDate cannot be after endDate');
      }
      return { startDate: params.startDate, endDate: params.endDate };
    }
  }
}

export async function computeBranchFinancialReport(
  prisma: PrismaClient,
  restaurantId: string,
  branchId: string,
  params: {
    period: ReportPeriod;
    date?: string;
    startDate?: string;
    endDate?: string;
  }
): Promise<FinancialReportSummary> {
  const { startDate, endDate } = resolveReportDateRange(params);
  const startDt = new Date(`${startDate}T00:00:00.000Z`);
  const endDt = new Date(`${endDate}T00:00:00.000Z`);
  const endExclusive = new Date(`${endDate}T00:00:00.000Z`);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

  const [sales, expenses, cogsEntries, payrollEntries, purchases, payrollPayments, online] =
    await Promise.all([
      prisma.manualSaleEntry.findMany({
        where: {
          restaurantId,
          branchId,
          saleDate: { gte: startDt, lte: endDt },
        },
        select: { grossAmount: true, discountAmount: true, refundAmount: true },
      }),
      prisma.expense.findMany({
        where: {
          restaurantId,
          branchId,
          expenseDate: { gte: startDt, lte: endDt },
        },
        select: { category: true, amount: true },
      }),
      // COGS strictly from actual inventory consumption/wastage, NEVER from PurchaseOrder
      prisma.inventoryLedger.findMany({
        where: {
          restaurantId,
          branchId,
          movementType: { in: ['CONSUMPTION', 'WASTAGE'] },
          createdAt: { gte: startDt, lt: endExclusive },
        },
        select: { totalCostSnapshot: true },
      }),
      // Salaries accrued from finalized/paid payroll runs (PayrollPayment is NEVER added on top)
      prisma.payrollEntry.findMany({
        where: {
          restaurantId,
          branchId,
          payrollRun: {
            status: { in: ['FINALIZED', 'PAID'] },
            periodEnd: { gte: startDt, lte: endDt },
          },
        },
        select: { netPay: true },
      }),
      prisma.purchaseOrder.aggregate({
        where: {
          restaurantId,
          branchId,
          purchaseDate: { gte: startDt, lte: endDt },
        },
        _sum: { totalAmount: true },
      }),
      prisma.payrollPayment.aggregate({
        where: {
          restaurantId,
          branchId,
          paymentDate: { gte: startDt, lte: endDt },
        },
        _sum: { amount: true },
      }),
      computeOnlineRevenue(prisma, restaurantId, branchId, startDate, endDate),
    ]);

  const zero = new Prisma.Decimal(0);
  let revenue = zero;
  let discounts = zero;
  let refunds = zero;
  for (const s of sales) {
    revenue = revenue.plus(s.grossAmount);
    discounts = discounts.plus(s.discountAmount);
    refunds = refunds.plus(s.refundAmount);
  }
  const counterRevenue = revenue;
  revenue = revenue.plus(online.gross);
  refunds = refunds.plus(online.refunds);
  const netRevenue = revenue.minus(discounts).minus(refunds);

  let costOfGoodsSold = zero;
  for (const c of cogsEntries) {
    costOfGoodsSold = costOfGoodsSold.plus(c.totalCostSnapshot);
  }
  const grossProfit = netRevenue.minus(costOfGoodsSold);

  let salaries = zero;
  for (const p of payrollEntries) {
    salaries = salaries.plus(p.netPay);
  }

  let rent = zero;
  let utilities = zero;
  let otherOperatingExpenses = zero;
  for (const e of expenses) {
    if (e.category === 'RENT') {
      rent = rent.plus(e.amount);
    } else if (e.category === 'ELECTRICITY' || e.category === 'GAS') {
      utilities = utilities.plus(e.amount);
    } else {
      otherOperatingExpenses = otherOperatingExpenses.plus(e.amount);
    }
  }

  const totalOperatingExpenses = salaries
    .plus(rent)
    .plus(utilities)
    .plus(otherOperatingExpenses);
  const netProfit = grossProfit.minus(totalOperatingExpenses);

  return {
    branchId,
    period: params.period,
    startDate,
    endDate,
    revenue: revenue.toFixed(2),
    counterRevenue: counterRevenue.toFixed(2),
    onlineRevenue: online.gross.toFixed(2),
    discounts: discounts.toFixed(2),
    refunds: refunds.toFixed(2),
    netRevenue: netRevenue.toFixed(2),
    costOfGoodsSold: costOfGoodsSold.toFixed(2),
    grossProfit: grossProfit.toFixed(2),
    salaries: salaries.toFixed(2),
    rent: rent.toFixed(2),
    utilities: utilities.toFixed(2),
    otherOperatingExpenses: otherOperatingExpenses.toFixed(2),
    totalOperatingExpenses: totalOperatingExpenses.toFixed(2),
    netProfit: netProfit.toFixed(2),
    notes: {
      inventoryPurchasesTotal: (purchases._sum.totalAmount ?? zero).toFixed(2),
      payrollCashPaidTotal: (payrollPayments._sum.amount ?? zero).toFixed(2),
      accountingRule:
        'COGS uses inventory consumption/wastage only (purchases excluded from double counting). Salaries use finalized payroll net pay (cash payroll disbursements excluded from double counting). Online orders count once completed and payment-verified, so do not type them into Daily Sales.',
    },
  };
}
