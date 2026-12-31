import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  Boxes,
  Building2,
  BookOpen,
  Contact,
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
import { ThemePicker } from '../components/ThemePicker';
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
      to: '/menu',
      label: 'Menu',
      icon: <BookOpen className="h-4 w-4" />,
      visible:
        Boolean(selectedRestaurantId && selectedBranchId) &&
        !isSuperAdmin &&
        can('menu.branch_override:manage'),
    },
    {
      to: '/customers',
      label: 'Customers',
      icon: <Contact className="h-4 w-4" />,
      // The API refuses riders the full customer list, so do not offer it to them.
      visible:
        Boolean(selectedRestaurantId && selectedBranchId) &&
        !isSuperAdmin &&
        can('customer:read_manage') &&
        !me?.assignments.some(
          (a) => a.branchId === selectedBranchId && a.roleCode === 'DELIVERY_RIDER'
        ),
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

  const closeDrawer = () => setDrawerOpen(false);

  const handleSignOut = async () => {
    await logout();
    navigate('/login');
  };

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const dockLinkClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? 'dock-active text-primary' : '';

  return (
    <div className="drawer lg:drawer-open">
      <input
        type="checkbox"
        className="drawer-toggle"
        checked={drawerOpen}
        readOnly
        tabIndex={-1}
        aria-hidden="true"
      />

      {/* Main Content Shell */}
      <div className="drawer-content flex min-h-screen min-w-0 flex-col bg-base-200">
        <header className="navbar sticky top-0 z-30 min-h-[56px] flex-wrap justify-between gap-2 border-b border-base-300 bg-base-100 px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setDrawerOpen(true)}
              className="btn btn-square btn-ghost lg:hidden"
            >
              <Menu className="size-5" />
            </button>

            {restaurantOptions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Active restaurant"
                  value={selectedRestaurantId ?? ''}
                  onChange={(e) => setSelectedRestaurantId(e.target.value || null)}
                  className="select select-sm w-auto truncate max-w-[165px] sm:max-w-[220px]"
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
                    className="select select-sm w-auto truncate max-w-[140px] sm:max-w-[200px]"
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

          <div className="ml-auto flex items-center gap-1">
            <ThemePicker />

            <NavLink
              to="/notifications"
              aria-label="Notifications"
              className="btn btn-square btn-ghost"
            >
              <span className="indicator">
                <Bell className="size-5" />
                {(notifData?.unreadCount ?? 0) > 0 ? (
                  <span className="badge indicator-item badge-primary badge-xs tabular-nums">
                    {notifData!.unreadCount}
                  </span>
                ) : null}
              </span>
            </NavLink>

            <NavLink to="/profile" className="btn btn-ghost gap-2 px-2">
              <span className="hidden max-w-[120px] truncate font-medium sm:inline">
                {me?.user.fullName}
              </span>
              <span className="badge badge-primary badge-sm">
                {isSuperAdmin
                  ? 'Super Admin'
                  : me?.assignments[0]?.roleCode.replace('_', ' ') ?? 'User'}
              </span>
            </NavLink>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 p-3 pb-24 sm:p-5 sm:pb-24 lg:p-6 lg:pb-8">
          <Outlet />
        </main>

        {/* Compact Mobile Bottom Quick Nav (max 4 items, avoids crowding) */}
        <nav
          aria-label="Quick navigation"
          className="dock dock-sm z-30 border-t border-base-300 bg-base-100 lg:hidden"
        >
          <NavLink to="/dashboard" className={dockLinkClass}>
            <LayoutDashboard className="size-4" />
            <span className="dock-label">Home</span>
          </NavLink>
          {selectedRestaurantId ? (
            <NavLink to="/branches" className={dockLinkClass}>
              <GitBranch className="size-4" />
              <span className="dock-label">Branches</span>
            </NavLink>
          ) : null}
          <NavLink to="/notifications" className={dockLinkClass}>
            <Bell className="size-4" />
            <span className="dock-label">Alerts</span>
          </NavLink>
          <NavLink to="/profile" className={dockLinkClass}>
            <ShieldAlert className="size-4" />
            <span className="dock-label">Security</span>
          </NavLink>
        </nav>
      </div>

      {/* Sidebar: always visible on desktop, slides in as a dialog on mobile */}
      <div
        className="drawer-side z-40"
        {...(drawerOpen
          ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Navigation menu' }
          : {})}
      >
        <div className="drawer-overlay" aria-hidden="true" onClick={closeDrawer} />
        <aside className="flex h-full w-64 max-w-[85vw] flex-col border-r border-base-300 bg-base-100">
          <div className="flex h-14 items-center gap-2.5 border-b border-base-300 px-4">
            <div className="avatar avatar-placeholder">
              <div className="w-8 rounded-field bg-primary text-primary-content">
                <span className="text-sm font-bold">R</span>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">Restora</div>
              <div className="truncate text-xs text-base-content/70">
                {isSuperAdmin ? 'Platform Super Admin' : 'Operations Console'}
              </div>
            </div>
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={closeDrawer}
              className="btn btn-square btn-ghost btn-sm lg:hidden"
            >
              <X className="size-5" />
            </button>
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto" aria-label="Main navigation">
            <ul className="menu w-full gap-0.5 p-3">
              {visibleNav.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    onClick={closeDrawer}
                    className={({ isActive }) =>
                      `min-h-[40px] gap-2.5 font-medium ${isActive ? 'menu-active' : ''}`
                    }
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="border-t border-base-300 p-3">
            <button
              type="button"
              onClick={handleSignOut}
              className="btn btn-ghost w-full justify-start gap-2.5"
            >
              <LogOut className="size-4" />
              <span>Sign out</span>
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
};
