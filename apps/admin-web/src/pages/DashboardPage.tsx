import React from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  BranchDashboardMetrics,
  PlatformDashboardSummary,
} from '@restora/shared-types';
import { ApiClientError } from '@restora/api-client';
import {
  Activity,
  AlertTriangle,
  Building2,
  Clock,
  GitBranch,
  IndianRupee,
  KeyRound,
  Lock,
  ShoppingBag,
  TrendingUp,
  CheckCircle2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Card,
  EmptyState,
  PageHeader,
  SimpleBarChart,
  SkeletonBlock,
  StatCard,
} from '../components/ui';
import { MonthlyTargetCard } from '../components/MonthlyTargetCard';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

export const DashboardPage: React.FC = () => {
  const { me, selectedRestaurantId, selectedBranchId } = useAuth();
  const isSuperAdmin = Boolean(me?.user.isSuperAdmin);

  const {
    data: platformDash,
    isLoading: platformLoading,
    error: platformError,
  } = useQuery({
    queryKey: ['platform', 'dashboard'],
    enabled: isSuperAdmin,
    queryFn: () =>
      apiClient.request<PlatformDashboardSummary>('GET', '/platform/dashboard'),
  });

  const {
    data: branchMetrics,
    isLoading: metricsLoading,
    error: metricsError,
  } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'dashboard-metrics'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    refetchInterval: 30_000,
    queryFn: () =>
      apiClient.request<BranchDashboardMetrics>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/dashboard-metrics`
      ),
  });

  if (isSuperAdmin) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Super Admin Dashboard"
          subtitle="Live platform-wide operational overview. Restaurant financial records remain strictly private."
        />

        <AlertBanner tone="info" title="Financial Privacy Boundary Active">
          Super Admin manages restaurants, branches, owners, and platform health. Viewing private branch financial records requires an explicit owner-approved <code>FinancialAccessGrant</code>.
        </AlertBanner>

        {platformLoading ? <SkeletonBlock rows={5} /> : null}
        {platformError ? (
          <AlertBanner tone="error">{(platformError as Error).message}</AlertBanner>
        ) : null}

        {platformDash ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Restaurants"
                value={platformDash.totals.restaurantsTotal}
                sublabel={`${platformDash.totals.restaurantsActive} active · ${platformDash.totals.restaurantsSuspended} suspended`}
                icon={<Building2 className="h-4 w-4" />}
              />
              <StatCard
                label="Dynamic Branches"
                value={platformDash.totals.branchesTotal}
                sublabel={`${platformDash.totals.branchesActive} active · ${platformDash.totals.branchesArchived} archived`}
                icon={<GitBranch className="h-4 w-4" />}
              />
              <StatCard
                label="Users & Owners"
                value={platformDash.totals.usersTotal}
                sublabel={`${platformDash.totals.ownersTotal} active branch owner assignments`}
                icon={<Users className="h-4 w-4" />}
              />
              <StatCard
                label="Active Financial Grants"
                value={platformDash.totals.activeFinancialGrantsCount}
                sublabel="Explicit owner-approved access grants"
                icon={<KeyRound className="h-4 w-4" />}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <SimpleBarChart
                title="Branches by Restaurant"
                subtitle="Live branch distribution across provisioned tenants"
                items={platformDash.branchesPerRestaurant.map((r) => ({
                  label: `${r.restaurantName} (${r.restaurantCode})`,
                  value: r.totalBranches,
                  secondary: r.activeBranches,
                }))}
              />
              <SimpleBarChart
                title="7-Day Platform Audit Activity"
                subtitle="Non-financial operational & security audit events"
                items={platformDash.dailyActivitySeries.map((d) => ({
                  label: d.date,
                  value: d.eventsCount,
                }))}
              />
            </div>

            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-base-content">
                  Recent Non-Financial Audit Events
                </h2>
                <Activity className="h-4 w-4 text-base-content/70" />
              </div>
              {platformDash.recentAuditLogs.length === 0 ? (
                <EmptyState
                  title="No audit activity yet"
                  description="Operational and security actions will appear here automatically."
                />
              ) : (
                <ul className="divide-y divide-base-300 text-xs sm:text-sm">
                  {platformDash.recentAuditLogs.map((log) => (
                    <li
                      key={log.id}
                      className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="accent">{log.action}</Badge>
                        <span className="text-xs text-base-content/70">
                          {log.entityType}
                        </span>
                      </div>
                      <span className="text-xs text-base-content/70 tabular-nums">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        ) : null}

        {selectedRestaurantId && selectedBranchId ? (
          <Card>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-base-content">
                Selected Branch Operational & Financial Gate
              </h2>
              <Lock className="h-4 w-4 text-base-content/70" />
            </div>
            {metricsLoading ? (
              <SkeletonBlock rows={2} />
            ) : metricsError ? (
              <AlertBanner tone="warning">
                {metricsError instanceof ApiClientError
                  ? `${metricsError.code}: ${metricsError.message}`
                  : (metricsError as Error).message}
              </AlertBanner>
            ) : branchMetrics ? (
              <div className="space-y-3">
                {!branchMetrics.financialAccess ? (
                  <AlertBanner tone="warning" title="Protected by Backend Financial Privacy">
                    FINANCIAL_ACCESS_GRANT_REQUIRED: Today&apos;s sales, expenses, and net profit are hidden because Super Admin lacks an explicit branch financial grant.
                  </AlertBanner>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <StatCard label="Today's Sales" value={`₹${branchMetrics.salesToday ?? '0.00'}`} />
                    <StatCard label="Today's Expenses" value={`₹${branchMetrics.expensesToday ?? '0.00'}`} />
                    <StatCard label="Net Profit Est." value={`₹${branchMetrics.netProfitEstimate ?? '0.00'}`} />
                  </div>
                )}
              </div>
            ) : null}
          </Card>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Branch Operational Overview"
        subtitle="Today's live snapshot scoped strictly to your selected branch."
      />

      {!selectedRestaurantId || !selectedBranchId ? (
        <EmptyState
          title="No active branch selected"
          description="Select an authorized branch from the top bar or contact your administrator."
        />
      ) : metricsLoading ? (
        <SkeletonBlock rows={4} />
      ) : metricsError ? (
        <AlertBanner tone="error">{(metricsError as Error).message}</AlertBanner>
      ) : branchMetrics ? (
        <>
          {!branchMetrics.financialAccess ? (
            <AlertBanner tone="warning" title="Financial Metrics Restricted">
              Financial records are strictly restricted to authorized branch financial personnel. Showing operational metrics only.
            </AlertBanner>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Today's Sales"
              value={
                branchMetrics.financialAccess
                  ? `₹${branchMetrics.salesToday ?? '0.00'}`
                  : 'Restricted'
              }
              sublabel={`Date: ${branchMetrics.date}`}
              icon={<IndianRupee className="h-4 w-4" />}
            />
            <StatCard
              label="Today's Expenses"
              value={
                branchMetrics.financialAccess
                  ? `₹${branchMetrics.expensesToday ?? '0.00'}`
                  : 'Restricted'
              }
              sublabel="Operating expenses today"
              icon={<IndianRupee className="h-4 w-4" />}
            />
            <StatCard
              label="Net Profit Estimate"
              value={
                branchMetrics.financialAccess
                  ? `₹${branchMetrics.netProfitEstimate ?? '0.00'}`
                  : 'Restricted'
              }
              sublabel="After COGS & operating costs"
              icon={<TrendingUp className="h-4 w-4" />}
            />
            <StatCard
              label="Orders Today"
              value={branchMetrics.ordersCount}
              sublabel="Counter sales + completed online orders"
              icon={<ShoppingBag className="h-4 w-4" />}
            />
          </div>

          {branchMetrics.monthlyTarget ? (
            <MonthlyTargetCard target={branchMetrics.monthlyTarget} />
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Online Orders Completed Today"
              value={branchMetrics.onlineCompletedTodayCount}
              sublabel={
                branchMetrics.completedAwaitingPaymentCount > 0
                  ? `${branchMetrics.completedAwaitingPaymentCount} completed but payment not verified, so not in sales`
                  : 'All completed orders are paid'
              }
              icon={<CheckCircle2 className="h-4 w-4" />}
            />
            <StatCard
              label="Pending Orders"
              value={branchMetrics.pendingOrdersCount}
              sublabel="Online orders not completed yet"
              icon={<Clock className="h-4 w-4" />}
            />
            <StatCard
              label="Inventory Alerts"
              value={branchMetrics.inventoryAlertsCount}
              sublabel="Items at or below minimum stock"
              icon={<AlertTriangle className="h-4 w-4" />}
            />
            <StatCard
              label="Staff Attendance Today"
              value={`${branchMetrics.attendanceToday.present} Present`}
              sublabel={`${branchMetrics.attendanceToday.halfDay} half-day · ${branchMetrics.attendanceToday.absent} absent · ${branchMetrics.attendanceToday.leave} leave`}
              icon={<UserCheck className="h-4 w-4" />}
            />
          </div>
        </>
      ) : null}
    </div>
  );
};
