import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  Boxes,
  Building2,
  ChefHat,
  FileBarChart,
  GitBranch,
  IndianRupee,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Shield,
  ShieldAlert,
  Store,
  Truck,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  visible: boolean;
}

export const AdminLayout: React.FC = () => {
  const {
    me,
    logout,
    selectedRestaurantId,
    selectedBranchId,
    setSelectedRestaurantId,
    setSelectedBranchId,
    can,
  } = useAuth();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isSuperAdmin = Boolean(me?.user.isSuperAdmin);

  // Fetch restaurants list for Super Admin context selector
  const { data: platformRestaurants } = useQuery({
    queryKey: ['platform', 'restaurants', 'selector'],
    enabled: isSuperAdmin,
    queryFn: () =>
      apiClient.request<Array<{ id: string; name: string; code: string }>>(
        'GET',
        '/platform/restaurants?page=1&limit=50'
      ),
  });

  const restaurantOptions = React.useMemo(() => {
    if (isSuperAdmin && platformRestaurants) {
      return platformRestaurants.map((r) => ({ id: r.id, name: r.name }));
    }
    const seen = new Map<string, string>();
    for (const a of me?.assignments ?? []) {
      seen.set(a.restaurantId, a.restaurantName);
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [isSuperAdmin, platformRestaurants, me?.assignments]);

  // Auto-select first restaurant for Super Admin if none selected
  useEffect(() => {
    if (!selectedRestaurantId && restaurantOptions.length > 0) {
      setSelectedRestaurantId(restaurantOptions[0]!.id);
    }
  }, [selectedRestaurantId, restaurantOptions, setSelectedRestaurantId]);

  const { data: branchOptions } = useQuery({
    queryKey: ['restaurants', selectedRestaurantId, 'branches', 'selector'],
    enabled: Boolean(selectedRestaurantId),
    queryFn: () =>
      apiClient.request<Array<{ id: string; name: string; status: string }>>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches`
      ),
  });

  useEffect(() => {
    if (
      selectedRestaurantId &&
      branchOptions &&
      branchOptions.length > 0 &&
      !branchOptions.some((b) => b.id === selectedBranchId)
    ) {
      setSelectedBranchId(branchOptions[0]!.id);
    }
  }, [selectedRestaurantId, branchOptions, selectedBranchId, setSelectedBranchId]);

  const { data: notifData } = useQuery({
    queryKey: ['notifications', 'unread-badge'],
    queryFn: () =>
      apiClient.request<{ unreadCount: number }>(
        'GET',
        '/notifications?page=1&limit=1'
      ),
    refetchInterval: 30000,
  });

  const navItems: NavItem[] = [
    {
      to: '/dashboard',
      label: isSuperAdmin ? 'Super Admin Dashboard' : 'Branch Overview',
      icon: <LayoutDashboard className="h-4 w-4" />,
      visible: true,
    },
    {
      to: '/orders',
      label: 'Orders & UPI',
      icon: <Receipt className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId && selectedBranchId) && can('order.online:read'),
    },
    {
      to: '/kitchen',
      label: 'Kitchen Display',
      icon: <ChefHat className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId && selectedBranchId) && can('order.kitchen:progress'),
    },
    {
      to: '/delivery',
      label: 'Delivery Dispatch',
      icon: <Truck className="h-4 w-4" />,
      visible:
        Boolean(selectedRestaurantId && selectedBranchId) &&
        (can('delivery.assign_track') || can('order.status:accept_dispatch')),
    },
    {
      to: '/daily-sales',
      label: 'Daily Sales',
      icon: <IndianRupee className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId && selectedBranchId) && can('daily_sales:read_close'),
    },
    {
      to: '/expenses',
      label: 'Expenses',
      icon: <Receipt className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId && selectedBranchId) && can('expense:manage'),
    },
    {
      to: '/staff-attendance',
      label: 'Staff & Attendance',
      icon: <UserCheck className="h-4 w-4" />,
      visible:
        Boolean(selectedRestaurantId && selectedBranchId) &&
        (can('staff:manage') || can('attendance:manage')),
    },
    {
      to: '/payroll',
      label: 'Payroll',
      icon: <Wallet className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId && selectedBranchId) && can('payroll:manage'),
    },
    {
      to: '/inventory',
      label: 'Inventory',
      icon: <Boxes className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId && selectedBranchId) && can('inventory:manage'),
    },
    {
      to: '/suppliers-purchases',
      label: 'Suppliers & Purchases',
      icon: <Truck className="h-4 w-4" />,
      visible:
        Boolean(selectedRestaurantId && selectedBranchId) &&
        (can('supplier:manage') || can('purchase:manage')),
    },
    {
      to: '/recipes',
      label: 'Recipes & Costing',
      icon: <ChefHat className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId && selectedBranchId) && can('recipe.costing:read_manage'),
    },
    {
      to: '/financial-reports',
      label: 'Financial Reports',
      icon: <FileBarChart className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId && selectedBranchId) && can('financial.pnl:read'),
    },
    {
      to: '/restaurants',
      label: 'Restaurants',
      icon: <Store className="h-4 w-4" />,
      visible: isSuperAdmin,
    },
    {
      to: '/restaurant-config',
      label: 'Restaurant Config',
      icon: <Building2 className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId) && (isSuperAdmin || can('restaurant.profile:manage')),
    },
    {
      to: '/branches',
      label: 'Branches',
      icon: <GitBranch className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId),
    },
    {
      to: '/owners',
      label: 'Owner Accounts',
      icon: <UserCog className="h-4 w-4" />,
      visible: isSuperAdmin,
    },
    {
      to: '/users',
      label: 'Staff & Users',
      icon: <Users className="h-4 w-4" />,
      visible: Boolean(selectedRestaurantId && selectedBranchId) && (isSuperAdmin || can('user.branch:manage')),
    },
    {
      to: '/roles',
      label: 'Roles & Permissions',
      icon: <Shield className="h-4 w-4" />,
      visible: true,
    },
    {
      to: '/financial-grants',
      label: 'Financial Grants',
      icon: <KeyRound className="h-4 w-4" />,
      visible:
        Boolean(selectedRestaurantId && selectedBranchId) &&
        (isSuperAdmin || can('grant.financial:manage') || can('daily_sales:read_close')),
    },
    {
      to: '/audit-logs',
      label: 'Audit Logs',
      icon: <Activity className="h-4 w-4" />,
      visible: isSuperAdmin || can('audit_log:read'),
    },
    {
      to: '/notifications',
      label: 'Notifications',
      icon: <Bell className="h-4 w-4" />,
      visible: true,
    },
    {
      to: '/profile',
      label: 'Profile & Security',
      icon: <ShieldAlert className="h-4 w-4" />,
      visible: true,
    },
  ];

  const visibleNav = navItems.filter((item) => item.visible);

  const renderLinks = (onSelect?: () => void) => (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Main navigation">
      {visibleNav.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          onClick={onSelect}
          className={({ isActive }) =>
            `flex min-h-[42px] items-center gap-2.5 rounded-control px-3 py-2 text-sm font-medium transition-colors ${
              isActive
                ? 'bg-accent-soft text-accent'
                : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
            }`
          }
        >
          {item.icon}
          <span className="truncate">{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-surface lg:flex">
        <div className="flex h-14 items-center gap-2.5 border-b border-border px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-control bg-accent text-sm font-bold text-white">
            R
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-ink">Restora</div>
            <div className="truncate text-[11px] text-ink-muted">
              {isSuperAdmin ? 'Platform Super Admin' : 'Operations Console'}
            </div>
          </div>
        </div>
        {renderLinks()}
        <div className="border-t border-border p-3">
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            className="flex min-h-[40px] w-full items-center gap-2.5 rounded-control px-3 py-2 text-sm font-medium text-ink-muted hover:bg-surface-muted hover:text-danger"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {drawerOpen ? (
        <div
          className="fixed inset-0 z-50 flex bg-ink/40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="flex h-full w-72 max-w-[85vw] flex-col bg-surface shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-control bg-accent text-xs font-bold text-white">
                  R
                </div>
                <span className="text-sm font-semibold text-ink">Restora</span>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-control text-ink-muted hover:bg-surface-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderLinks(() => setDrawerOpen(false))}
            <div className="border-t border-border p-3">
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  navigate('/login');
                }}
                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-control px-3 py-2 text-sm font-medium text-danger hover:bg-surface-muted"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-[56px] flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/95 px-3 py-2 backdrop-blur sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-control border border-border bg-surface text-ink hover:bg-surface-muted lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            {restaurantOptions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Active restaurant"
                  value={selectedRestaurantId ?? ''}
                  onChange={(e) => setSelectedRestaurantId(e.target.value || null)}
                  className="h-9 max-w-[165px] truncate rounded-control border border-border bg-canvas px-2 text-xs font-medium text-ink sm:max-w-[200px]"
                >
                  {restaurantOptions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                {branchOptions && branchOptions.length > 0 ? (
                  <select
                    aria-label="Active branch"
                    value={selectedBranchId ?? ''}
                    onChange={(e) => setSelectedBranchId(e.target.value || null)}
                    className="h-9 max-w-[140px] truncate rounded-control border border-border bg-canvas px-2 text-xs font-medium text-ink sm:max-w-[180px]"
                  >
                    {branchOptions.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.status})
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <NavLink
              to="/notifications"
              aria-label="Notifications"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-control border border-border bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink"
            >
              <Bell className="h-4 w-4" />
              {(notifData?.unreadCount ?? 0) > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white tabular-nums">
                  {notifData!.unreadCount}
                </span>
              ) : null}
            </NavLink>

            <NavLink
              to="/profile"
              className="flex min-h-[40px] items-center gap-2 rounded-control border border-border bg-surface px-2.5 py-1 text-xs hover:bg-surface-muted"
            >
              <span className="hidden max-w-[120px] truncate font-medium text-ink sm:inline">
                {me?.user.fullName}
              </span>
              <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase text-accent">
                {isSuperAdmin
                  ? 'Super Admin'
                  : me?.assignments[0]?.roleCode.replace('_', ' ') ?? 'User'}
              </span>
            </NavLink>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 p-3 pb-20 sm:p-5 lg:p-6 lg:pb-8">
          <Outlet />
        </main>

        {/* Compact Mobile Bottom Quick Nav (max 4 items, avoids crowding) */}
        <nav
          aria-label="Quick navigation"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-border bg-surface px-2 py-1 lg:hidden"
        >
          <NavLink
            to="/dashboard"
            className={({ isActive }) =>
              `flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-2 text-[11px] font-medium ${
                isActive ? 'text-accent' : 'text-ink-muted'
              }`
            }
          >
            <LayoutDashboard className="h-4 w-4" />
            <span>Home</span>
          </NavLink>
          {selectedRestaurantId ? (
            <NavLink
              to="/branches"
              className={({ isActive }) =>
                `flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-2 text-[11px] font-medium ${
                  isActive ? 'text-accent' : 'text-ink-muted'
                }`
              }
            >
              <GitBranch className="h-4 w-4" />
              <span>Branches</span>
            </NavLink>
          ) : null}
          <NavLink
            to="/notifications"
            className={({ isActive }) =>
              `flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-2 text-[11px] font-medium ${
                isActive ? 'text-accent' : 'text-ink-muted'
              }`
            }
          >
            <Bell className="h-4 w-4" />
            <span>Alerts</span>
          </NavLink>
          <NavLink
            to="/profile"
            className={({ isActive }) =>
              `flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-2 text-[11px] font-medium ${
                isActive ? 'text-accent' : 'text-ink-muted'
              }`
            }
          >
            <ShieldAlert className="h-4 w-4" />
            <span>Security</span>
          </NavLink>
        </nav>
      </div>
    </div>
  );
};
