import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  REPORT_PERIODS,
  type FinancialReportSummary,
  type ReportPeriod,
} from '@restora/shared-types';
import {
  AlertBanner,
  Card,
  EmptyState,
  PageHeader,
  SelectField,
  SkeletonBlock,
  StatCard,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

export const FinancialReportsPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();

  const [period, setPeriod] = useState<ReportPeriod>('MONTHLY');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));

  const queryParams = new URLSearchParams({ period });
  if (period === 'CUSTOM') {
    queryParams.set('startDate', startDate);
    queryParams.set('endDate', endDate);
  } else {
    queryParams.set('date', date);
  }

  const { data, isLoading, error } = useQuery({
    queryKey: [
      'branches',
      selectedRestaurantId,
      selectedBranchId,
      'financial-reports',
      period,
      date,
      startDate,
      endDate,
    ],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<FinancialReportSummary>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/financial-reports?${queryParams.toString()}`
      ),
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch"
        description="Choose a single authorized branch to view its financial statement."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Branch Financial Reports (P&L)"
        subtitle="Single-branch Profit & Loss statement. Consolidated multi-branch reports are strictly prohibited."
      />

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SelectField
            label="Report Period"
            value={period}
            onChange={(e) => setPeriod(e.target.value as ReportPeriod)}
          >
            {REPORT_PERIODS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </SelectField>
          {period === 'CUSTOM' ? (
            <>
              <TextField
                label="Start Date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
              <TextField
                label="End Date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </>
          ) : (
            <TextField
              label="Reference Date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          )}
        </div>
      </Card>

      {isLoading ? (
        <SkeletonBlock rows={5} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : data ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Net Revenue" value={`₹${data.netRevenue}`} />
            <StatCard label="Cost of Goods Sold" value={`₹${data.costOfGoodsSold}`} />
            <StatCard label="Operating Expenses" value={`₹${data.totalOperatingExpenses}`} />
            <StatCard label="Net Profit" value={`₹${data.netProfit}`} />
          </div>

          <Card className="space-y-3">
            <div className="flex items-center justify-between border-b border-base-300 pb-2">
              <h2 className="text-sm font-semibold text-base-content">
                Accounting Statement ({data.startDate} to {data.endDate})
              </h2>
            </div>
            <dl className="divide-y divide-base-300 text-sm">
              {[
                ['Counter Sales (typed in)', data.counterRevenue],
                ['Online Orders (completed and paid)', data.onlineRevenue],
                ['Gross Revenue', data.revenue],
                ['Discounts', `-${data.discounts}`],
                ['Refunds', `-${data.refunds}`],
                ['Net Revenue', data.netRevenue],
                ['Cost of Goods Sold (Consumption & Wastage)', `-${data.costOfGoodsSold}`],
                ['Gross Profit', data.grossProfit],
                ['Salaries (Finalized Payroll Net Pay)', `-${data.salaries}`],
                ['Rent', `-${data.rent}`],
                ['Utilities (Gas & Electricity)', `-${data.utilities}`],
                ['Other Operating Expenses', `-${data.otherOperatingExpenses}`],
                ['Total Operating Expenses', `-${data.totalOperatingExpenses}`],
                ['Net Profit', data.netProfit],
              ].map(([label, val]) => (
                <div key={label} className="flex items-center justify-between py-2">
                  <dt className="text-base-content/70">{label}</dt>
                  <dd className="font-semibold text-base-content tabular-nums">
                    ₹{val}
                  </dd>
                </div>
              ))}
            </dl>

            <AlertBanner tone="info" title="Double-Counting Prevention">
              {data.notes.accountingRule} (Period Inventory Purchases: ₹{data.notes.inventoryPurchasesTotal} · Cash Payroll Disbursed: ₹{data.notes.payrollCashPaidTotal})
            </AlertBanner>
          </Card>
        </>
      ) : null}
    </div>
  );
};
