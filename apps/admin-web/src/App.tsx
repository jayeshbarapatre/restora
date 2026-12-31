import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiClientError } from '@restora/api-client';
import { SkeletonBlock } from './components/ui';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AdminLayout } from './layouts/AdminLayout';

const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const RestaurantsPage = lazy(() =>
  import('./pages/RestaurantsPage').then((m) => ({ default: m.RestaurantsPage }))
);
const RestaurantConfigPage = lazy(() =>
  import('./pages/RestaurantConfigPage').then((m) => ({
    default: m.RestaurantConfigPage,
  }))
);
const BranchesPage = lazy(() =>
  import('./pages/BranchesPage').then((m) => ({ default: m.BranchesPage }))
);
const OwnersPage = lazy(() =>
  import('./pages/OwnersPage').then((m) => ({ default: m.OwnersPage }))
);
const UsersPage = lazy(() =>
  import('./pages/UsersPage').then((m) => ({ default: m.UsersPage }))
);
const RolesPermissionsPage = lazy(() =>
  import('./pages/RolesPermissionsPage').then((m) => ({
    default: m.RolesPermissionsPage,
  }))
);
const FinancialGrantsPage = lazy(() =>
  import('./pages/FinancialGrantsPage').then((m) => ({
    default: m.FinancialGrantsPage,
  }))
);
const AuditLogsPage = lazy(() =>
  import('./pages/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage }))
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  }))
);
const ProfileSecurityPage = lazy(() =>
  import('./pages/ProfileSecurityPage').then((m) => ({
    default: m.ProfileSecurityPage,
  }))
);
const DailySalesPage = lazy(() =>
  import('./pages/DailySalesPage').then((m) => ({ default: m.DailySalesPage }))
);
const ExpensesPage = lazy(() =>
  import('./pages/ExpensesPage').then((m) => ({ default: m.ExpensesPage }))
);
const StaffAttendancePage = lazy(() =>
  import('./pages/StaffAttendancePage').then((m) => ({
    default: m.StaffAttendancePage,
  }))
);
const PayrollPage = lazy(() =>
  import('./pages/PayrollPage').then((m) => ({ default: m.PayrollPage }))
);
const InventoryPage = lazy(() =>
  import('./pages/InventoryPage').then((m) => ({ default: m.InventoryPage }))
);
const SuppliersPurchasesPage = lazy(() =>
  import('./pages/SuppliersPurchasesPage').then((m) => ({
    default: m.SuppliersPurchasesPage,
  }))
);
const RecipesPage = lazy(() =>
  import('./pages/RecipesPage').then((m) => ({ default: m.RecipesPage }))
);
const FinancialReportsPage = lazy(() =>
  import('./pages/FinancialReportsPage').then((m) => ({
    default: m.FinancialReportsPage,
  }))
);
const OrdersPage = lazy(() =>
  import('./pages/OrdersPage').then((m) => ({ default: m.OrdersPage }))
);
const MenuPage = lazy(() =>
  import('./pages/MenuPage').then((m) => ({ default: m.MenuPage }))
);
const CustomersPage = lazy(() =>
  import('./pages/CustomersPage').then((m) => ({ default: m.CustomersPage }))
);
const KitchenPage = lazy(() =>
  import('./pages/KitchenPage').then((m) => ({ default: m.KitchenPage }))
);
const DeliveryDispatchPage = lazy(() =>
  import('./pages/DeliveryDispatchPage').then((m) => ({
    default: m.DeliveryDispatchPage,
  }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (
          error instanceof ApiClientError &&
          error.status >= 400 &&
          error.status < 500
        ) {
          return false;
        }
        return failureCount < 2;
      },
    },
  },
});

const PageFallback: React.FC = () => (
  <div className="mx-auto max-w-4xl p-6">
    <SkeletonBlock rows={4} />
  </div>
);

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isBootstrapping } = useAuth();
  if (isBootstrapping) {
    return (
      <div className="mx-auto max-w-md p-8">
        <SkeletonBlock rows={4} />
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

const LoginGate: React.FC = () => {
  const { isAuthenticated, isBootstrapping } = useAuth();
  if (isBootstrapping) {
    return (
      <div className="mx-auto max-w-md p-8">
        <SkeletonBlock rows={4} />
      </div>
    );
  }
  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }
  return <LoginPage />;
};

export const App: React.FC = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/login" element={<LoginGate />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="dashboard" element={<DashboardPage />} />
              <Route path="restaurants" element={<RestaurantsPage />} />
              <Route path="restaurant-config" element={<RestaurantConfigPage />} />
              <Route path="branches" element={<BranchesPage />} />
              <Route path="owners" element={<OwnersPage />} />
              <Route path="users" element={<UsersPage />} />
              <Route path="roles" element={<RolesPermissionsPage />} />
              <Route path="financial-grants" element={<FinancialGrantsPage />} />
              <Route path="audit-logs" element={<AuditLogsPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="profile" element={<ProfileSecurityPage />} />
              <Route path="daily-sales" element={<DailySalesPage />} />
              <Route path="expenses" element={<ExpensesPage />} />
              <Route path="staff-attendance" element={<StaffAttendancePage />} />
              <Route path="payroll" element={<PayrollPage />} />
              <Route path="inventory" element={<InventoryPage />} />
              <Route path="suppliers-purchases" element={<SuppliersPurchasesPage />} />
              <Route path="recipes" element={<RecipesPage />} />
              <Route path="financial-reports" element={<FinancialReportsPage />} />
              <Route path="orders" element={<OrdersPage />} />
              <Route path="menu" element={<MenuPage />} />
              <Route path="customers" element={<CustomersPage />} />
              <Route path="kitchen" element={<KitchenPage />} />
              <Route path="delivery" element={<DeliveryDispatchPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  </QueryClientProvider>
);
