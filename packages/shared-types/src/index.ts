export const ROLE_CODES = [
  'SUPER_ADMIN',
  'RESTAURANT_ADMIN',
  'BRANCH_OWNER',
  'BRANCH_MANAGER',
  'BRANCH_ACCOUNTANT',
  'CASHIER',
  'KITCHEN_STAFF',
  'DELIVERY_RIDER',
] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export const CLIENT_PLATFORMS = [
  'ADMIN_WEB',
  'MOBILE_APP',
  'CUSTOMER_PWA',
  'WORKER',
] as const;

export type ClientPlatform = (typeof CLIENT_PLATFORMS)[number];

export const USER_STATUSES = ['ACTIVE', 'INACTIVE', 'LOCKED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const RESTAURANT_STATUSES = ['ACTIVE', 'SUSPENDED', 'ARCHIVED'] as const;
export type RestaurantStatus = (typeof RESTAURANT_STATUSES)[number];

export const BRANCH_STATUSES = ['ACTIVE', 'INACTIVE', 'MAINTENANCE', 'ARCHIVED'] as const;
export type BranchStatus = (typeof BRANCH_STATUSES)[number];

export const FINANCIAL_ACCESS_LEVELS = ['READ_ONLY', 'READ_WRITE'] as const;
export type FinancialAccessLevel = (typeof FINANCIAL_ACCESS_LEVELS)[number];

export const SCOPE_LEVELS = ['PLATFORM', 'RESTAURANT', 'BRANCH'] as const;
export type ScopeLevel = (typeof SCOPE_LEVELS)[number];

export const CROSS_BRANCH_ALLOWED_MODULES = [
  'restaurants',
  'branches',
  'customers',
  'menu',
  'orders',
  'kitchen',
  'advance_orders',
  'delivery',
  'staff',
  'attendance',
  'inventory',
  'suppliers',
] as const;

export type CrossBranchAllowedModule =
  (typeof CROSS_BRANCH_ALLOWED_MODULES)[number];

export const PERMISSION_DEFINITIONS = [
  {
    code: 'platform.restaurant:manage',
    module: 'platform',
    action: 'manage',
    isFinancial: false,
    description: 'Create and configure independent restaurants on the platform.',
  },
  {
    code: 'restaurant.profile:manage',
    module: 'restaurants',
    action: 'manage',
    isFinancial: false,
    description: 'View and update non-financial restaurant settings.',
  },
  {
    code: 'branch:create_manage',
    module: 'branches',
    action: 'manage',
    isFinancial: false,
    description: 'Create and manage branches dynamically inside a restaurant.',
  },
  {
    code: 'branch.settings:delivery_upi',
    module: 'branches',
    action: 'configure',
    isFinancial: false,
    description: 'Configure branch delivery pricing parameters and UPI VPA/QR identity.',
  },
  {
    code: 'user.branch:manage',
    module: 'users',
    action: 'manage',
    isFinancial: false,
    description: 'Create staff/owner accounts and assign roles to branches.',
  },
  {
    code: 'grant.cross_branch:manage',
    module: 'grants',
    action: 'cross_branch',
    isFinancial: false,
    description: 'Issue or revoke view-only non-financial cross-branch grants.',
  },
  {
    code: 'grant.financial:manage',
    module: 'grants',
    action: 'financial',
    isFinancial: true,
    description: 'Issue or revoke explicit branch financial access grants.',
  },
  {
    code: 'customer:read_manage',
    module: 'customers',
    action: 'manage',
    isFinancial: false,
    description: 'View and manage restaurant customer directory entries.',
  },
  {
    code: 'menu.catalog:manage',
    module: 'menu',
    action: 'manage_catalog',
    isFinancial: false,
    description: 'Manage restaurant shared base menu categories and items.',
  },
  {
    code: 'menu.branch_override:manage',
    module: 'menu',
    action: 'manage_branch',
    isFinancial: false,
    description: 'Toggle branch menu availability and branch price overrides.',
  },
  {
    code: 'order.online:read',
    module: 'orders',
    action: 'read',
    isFinancial: false,
    description: 'View branch orders.',
  },
  {
    code: 'order.walkin:create',
    module: 'orders',
    action: 'create_walkin',
    isFinancial: false,
    description: 'Create walk-in counter orders.',
  },
  {
    code: 'order.status:accept_dispatch',
    module: 'orders',
    action: 'advance_status',
    isFinancial: false,
    description: 'Move orders through branch fulfillment states.',
  },
  {
    code: 'order.kitchen:progress',
    module: 'kitchen',
    action: 'progress',
    isFinancial: false,
    description: 'Update own-branch kitchen preparation status.',
  },
  {
    code: 'order.advance:manage',
    module: 'advance_orders',
    action: 'manage',
    isFinancial: false,
    description: 'Manage advance orders and scheduled reminders.',
  },
  {
    code: 'order.correction:create_approve',
    module: 'order_corrections',
    action: 'correction',
    isFinancial: true,
    description: 'Create or approve auditable refund and price corrections.',
  },
  {
    code: 'delivery.assign_track',
    module: 'delivery',
    action: 'manage',
    isFinancial: false,
    description: 'Assign riders and update delivery status.',
  },
  {
    code: 'payment.upi:verify',
    module: 'payments',
    action: 'verify_upi',
    isFinancial: true,
    description: 'Manually verify or reject incoming UPI payments.',
  },
  {
    code: 'daily_sales:read_close',
    module: 'daily_sales',
    action: 'manage',
    isFinancial: true,
    description: 'View and close branch daily sales registers.',
  },
  {
    code: 'expense:manage',
    module: 'expenses',
    action: 'manage',
    isFinancial: true,
    description: 'Create and view branch expense records.',
  },
  {
    code: 'staff:manage',
    module: 'staff',
    action: 'manage',
    isFinancial: false,
    description: 'Manage branch staff profiles.',
  },
  {
    code: 'attendance:manage',
    module: 'attendance',
    action: 'manage',
    isFinancial: false,
    description: 'Mark and review branch staff attendance.',
  },
  {
    code: 'payroll:manage',
    module: 'payroll',
    action: 'manage',
    isFinancial: true,
    description: 'Calculate, finalize, and view branch payroll.',
  },
  {
    code: 'inventory:manage',
    module: 'inventory',
    action: 'manage',
    isFinancial: false,
    description: 'Manage branch stock items and movements.',
  },
  {
    code: 'recipe.costing:read_manage',
    module: 'recipes',
    action: 'costing',
    isFinancial: true,
    description: 'View and manage recipe ingredient costing.',
  },
  {
    code: 'supplier:manage',
    module: 'suppliers',
    action: 'manage',
    isFinancial: false,
    description: 'Manage branch suppliers.',
  },
  {
    code: 'purchase:manage',
    module: 'purchases',
    action: 'manage',
    isFinancial: true,
    description: 'Record and view branch purchase orders and invoices.',
  },
  {
    code: 'financial.pnl:read',
    module: 'pnl',
    action: 'read',
    isFinancial: true,
    description: 'View single-branch Profit & Loss statements.',
  },
  {
    code: 'reports.operational:export',
    module: 'reports',
    action: 'export_operational',
    isFinancial: false,
    description: 'Export non-financial operational reports.',
  },
  {
    code: 'reports.financial:export',
    module: 'reports',
    action: 'export_financial',
    isFinancial: true,
    description: 'Export single-branch financial reports.',
  },
  {
    code: 'notification:read',
    module: 'notifications',
    action: 'read',
    isFinancial: false,
    description: 'Read user notifications.',
  },
  {
    code: 'audit_log:read',
    module: 'audit_logs',
    action: 'read',
    isFinancial: false,
    description: 'View audit logs within authorized scope.',
  },
  {
    code: 'backup.platform:manage',
    module: 'backups',
    action: 'platform_manage',
    isFinancial: false,
    description: 'Trigger and inspect platform backups.',
  },
  {
    code: 'backup.branch:export',
    module: 'backups',
    action: 'branch_export',
    isFinancial: true,
    description: 'Export branch-scoped operational and financial backup bundles.',
  },
] as const;

export type PermissionCode = (typeof PERMISSION_DEFINITIONS)[number]['code'];

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'TOKEN_EXPIRED'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_LOCKED'
  | 'FORBIDDEN'
  | 'CONSOLIDATED_FINANCIALS_PROHIBITED'
  | 'FINANCIAL_ACCESS_GRANT_REQUIRED'
  | 'CROSS_BRANCH_WRITE_FORBIDDEN'
  | 'ORDER_CANCELLATION_FORBIDDEN'
  | 'RESOURCE_NOT_FOUND'
  | 'CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'INVALID_STATE_TRANSITION'
  | 'DELIVERY_OUT_OF_RANGE'
  | 'RATE_LIMIT_EXCEEDED'
  | 'ROUTING_SERVICE_UNAVAILABLE'
  | 'INTERNAL_SERVER_ERROR';

export interface ApiMeta {
  requestId: string;
  timestamp: string;
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta: ApiMeta;
}

export interface ApiErrorDetail {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
  requestId: string;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorDetail;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface AuthUserProfile {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  isSuperAdmin: boolean;
  status: UserStatus;
}

export interface AuthBranchAssignment {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  branchId: string | null;
  branchName: string | null;
  branchSlug: string | null;
  roleCode: RoleCode;
  isOwner: boolean;
  permissions: PermissionCode[];
}

export interface AuthCrossBranchViewGrant {
  id: string;
  restaurantId: string;
  targetBranchId: string;
  targetBranchName: string;
  allowedModules: string[];
  expiresAt: string | null;
}

export interface AuthFinancialAccessGrant {
  id: string;
  restaurantId: string;
  branchId: string;
  branchName: string;
  accessLevel: FinancialAccessLevel;
  expiresAt: string | null;
}

export interface AuthMePayload {
  user: AuthUserProfile;
  assignments: AuthBranchAssignment[];
  crossBranchViewGrants: AuthCrossBranchViewGrant[];
  financialAccessGrants: AuthFinancialAccessGrant[];
}

export interface NotificationItem {
  id: string;
  restaurantId: string | null;
  branchId: string | null;
  type: string;
  title: string;
  body: string;
  metadataJson: Record<string, unknown> | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface PlatformDashboardSummary {
  totals: {
    restaurantsTotal: number;
    restaurantsActive: number;
    restaurantsSuspended: number;
    branchesTotal: number;
    branchesActive: number;
    branchesInactive: number;
    branchesArchived: number;
    usersTotal: number;
    ownersTotal: number;
    activeFinancialGrantsCount: number;
  };
  branchesPerRestaurant: Array<{
    restaurantId: string;
    restaurantName: string;
    restaurantCode: string;
    status: RestaurantStatus;
    totalBranches: number;
    activeBranches: number;
  }>;
  dailyActivitySeries: Array<{
    date: string;
    eventsCount: number;
  }>;
  recentAuditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    restaurantId: string | null;
    branchId: string | null;
    actorUserId: string | null;
    createdAt: string;
  }>;
}

export interface RbacRoleDetail {
  id: string;
  code: RoleCode;
  name: string;
  scopeLevel: ScopeLevel;
  isSystem: boolean;
  description: string | null;
  permissions: Array<{
    id: string;
    code: PermissionCode;
    module: string;
    action: string;
    isFinancial: boolean;
    description: string | null;
  }>;
}

export const SALES_CHANNELS = ['DINE_IN', 'TAKEAWAY', 'DELIVERY'] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

export const PAYMENT_METHODS = ['CASH', 'UPI', 'CARD', 'OTHER'] as const;
export type PaymentMethodCode = (typeof PAYMENT_METHODS)[number];

export const EXPENSE_CATEGORIES = [
  'RAW_MATERIALS',
  'VEGETABLES',
  'GROCERY',
  'GAS',
  'ELECTRICITY',
  'RENT',
  'STAFF',
  'REPAIRS',
  'PACKAGING',
  'TRANSPORT',
  'CLEANING',
  'OTHER',
] as const;
export type ExpenseCategoryCode = (typeof EXPENSE_CATEGORIES)[number];

export const SALARY_TYPES = ['MONTHLY', 'DAILY', 'HOURLY'] as const;
export type SalaryType = (typeof SALARY_TYPES)[number];

export const EMPLOYMENT_STATUSES = ['ACTIVE', 'ON_LEAVE', 'TERMINATED'] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const INVENTORY_UNITS = ['KG', 'G', 'L', 'ML', 'PCS'] as const;
export type InventoryUnit = (typeof INVENTORY_UNITS)[number];

export const INVENTORY_MOVEMENT_TYPES = [
  'OPENING',
  'PURCHASE',
  'CONSUMPTION',
  'WASTAGE',
  'ADJUSTMENT',
] as const;
export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number];

export const REPORT_PERIODS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY', 'CUSTOM'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

export interface BranchMonthlyTargetProgress {
  /** YYYY-MM */
  month: string;
  /** Null until a target is set for this month */
  targetAmount: string | null;
  achievedAmount: string;
  remainingAmount: string | null;
  daysLeft: number;
}

export interface BranchDashboardMetrics {
  date: string;
  financialAccess: boolean;
  salesToday: string | null;
  expensesToday: string | null;
  netProfitEstimate: string | null;
  /** Counter sales orders typed in today plus online orders completed today */
  ordersCount: number;
  pendingOrdersCount: number;
  onlineCompletedTodayCount: number;
  /** Completed online orders not yet counted as revenue because payment is not verified */
  completedAwaitingPaymentCount: number;
  /** Null when the caller has no branch financial access */
  monthlyTarget: BranchMonthlyTargetProgress | null;
  inventoryAlertsCount: number;
  attendanceToday: {
    present: number;
    halfDay: number;
    absent: number;
    leave: number;
    totalMarked: number;
  };
}

export interface FinancialReportSummary {
  branchId: string;
  period: ReportPeriod;
  startDate: string;
  endDate: string;
  revenue: string;
  /** Parts of revenue: typed-in daily sales, and completed and paid online orders */
  counterRevenue: string;
  onlineRevenue: string;
  discounts: string;
  refunds: string;
  netRevenue: string;
  costOfGoodsSold: string;
  grossProfit: string;
  salaries: string;
  rent: string;
  utilities: string;
  otherOperatingExpenses: string;
  totalOperatingExpenses: string;
  netProfit: string;
  notes: {
    inventoryPurchasesTotal: string;
    payrollCashPaidTotal: string;
    accountingRule: string;
  };
}

export const FOOD_TYPES = ['VEG', 'EGG', 'NON_VEG'] as const;
export type FoodType = (typeof FOOD_TYPES)[number];

export const DELIVERY_ROUNDING_MODES = ['ROUND_UP_KM', 'ROUND_UP_RUPEE'] as const;
export type DeliveryRoundingMode = (typeof DELIVERY_ROUNDING_MODES)[number];

export const ORDER_CHANNELS = ['ONLINE', 'WALK_IN'] as const;
export type OrderChannel = (typeof ORDER_CHANNELS)[number];

export const ORDER_TYPES = ['DELIVERY', 'PICKUP', 'DINE_IN'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const ORDER_STATUSES = [
  'NEW',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'DISPATCHED',
  'COMPLETED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_PAYMENT_METHODS = ['UPI', 'CASH'] as const;
export type OrderPaymentMethod = (typeof ORDER_PAYMENT_METHODS)[number];

export const ORDER_PAYMENT_STATUSES = [
  'PENDING',
  'CUSTOMER_CLAIMED',
  'VERIFIED',
  'FAILED',
  'ADJUSTED',
] as const;
export type OrderPaymentStatus = (typeof ORDER_PAYMENT_STATUSES)[number];

export const PAYMENT_TX_STATUSES = [
  'INITIATED',
  'CUSTOMER_SUBMITTED',
  'VERIFIED',
  'REJECTED',
] as const;
export type PaymentTxStatus = (typeof PAYMENT_TX_STATUSES)[number];

export interface BranchDeliveryConfigDto {
  id: string;
  branchId: string;
  isActive: boolean;
  perKmRate: string;
  minimumFee: string;
  maxRadiusKm: string;
  roundingMode: DeliveryRoundingMode;
}

export interface PublicBranchSummary {
  id: string;
  name: string;
  slug: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  postalCode: string;
  latitude: number | null;
  longitude: number | null;
  isAcceptingOnlineOrders: boolean;
  hasUpiConfigured: boolean;
  deliveryConfig: BranchDeliveryConfigDto | null;
}

export interface PublicRestaurantInfo {
  id: string;
  name: string;
  slug: string;
  code: string;
  logoUrl: string | null;
  currencyCode: string;
  timezone: string;
  activeBranchesCount: number;
  branches: PublicBranchSummary[];
}

export interface PublicMenuCategory {
  name: string;
  itemCount: number;
}

export interface PublicMenuItem {
  id: string;
  categoryName: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  foodType: FoodType;
  price: string;
  /** Set when only this branch sells the item */
  onlyAtBranchName: string | null;
}

/** One item on a branch's own menu page */
export interface BranchMenuItemDto {
  id: string;
  name: string;
  categoryName: string;
  description: string | null;
  imageUrl: string | null;
  foodType: FoodType;
  price: string;
  isAvailable: boolean;
  /** Shared items come from the restaurant menu; the others belong to this branch */
  isShared: boolean;
}

export interface PublicMenuResponse {
  restaurantId: string;
  restaurantSlug: string;
  currencyCode: string;
  branchId: string | null;
  categories: PublicMenuCategory[];
  items: PublicMenuItem[];
}

export interface DeliveryQuoteBranchCandidate {
  branchId: string;
  branchName: string;
  branchSlug: string;
  city: string;
  distanceMeters: number;
  distanceKm: number;
  billableKm: number;
  deliveryFeeAmount: string;
  maxRadiusKm: number;
  isEligible: boolean;
  rejectionReason: string | null;
}

export interface DeliveryQuoteResult {
  orderType: 'DELIVERY' | 'PICKUP';
  eligible: boolean;
  selectedBranch: {
    id: string;
    name: string;
    slug: string;
    addressLine1: string;
    city: string;
    state: string;
    distanceMeters: number | null;
    distanceKm: number | null;
    billableKm: number | null;
    deliveryFeeAmount: string;
    ruleSnapshot: {
      perKmRate: string;
      minimumFee: string;
      maxRadiusKm: string;
      roundingMode: DeliveryRoundingMode;
      routingEngine: 'OSRM';
    } | null;
  } | null;
  candidates: DeliveryQuoteBranchCandidate[];
}

export interface PublicOrderItemSummary {
  id: string;
  menuItemId: string;
  itemNameSnapshot: string;
  unitPriceSnapshot: string;
  quantity: number;
  lineTotal: string;
}

export interface PublicOrderStatusHistoryEntry {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  notes: string | null;
  changedAt: string;
}

export interface PublicOrderCreated {
  orderId: string;
  orderNumber: string;
  trackingToken: string;
  restaurantName: string;
  restaurantSlug: string;
  branchId: string;
  branchName: string;
  orderType: OrderType;
  status: OrderStatus;
  paymentMethod: OrderPaymentMethod;
  paymentStatus: OrderPaymentStatus;
  subtotalAmount: string;
  deliveryFeeAmount: string;
  totalAmount: string;
  deliveryDistanceMeters: number | null;
  upiPayment: {
    upiId: string;
    payeeName: string;
    amount: string;
    currency: string;
    transactionNote: string;
    intentUri: string;
    appLinks: UpiAppPaymentLinks;
  };
  isAdvanceOrder: boolean;
  scheduledFor: string | null;
  createdAt: string;
}

export interface UpiAppPaymentLinks {
  generic: string;
  gpay: string;
  phonepe: string;
  paytm: string;
}

export interface PublicOrderTracking {
  orderId: string;
  orderNumber: string;
  trackingToken: string;
  restaurantName: string;
  restaurantSlug: string;
  branchId: string;
  branchName: string;
  branchCity: string;
  orderType: OrderType;
  status: OrderStatus;
  paymentMethod: OrderPaymentMethod;
  paymentStatus: OrderPaymentStatus;
  customerName: string;
  deliveryAddressLine1: string | null;
  deliveryCity: string | null;
  deliveryDistanceMeters: number | null;
  subtotalAmount: string;
  deliveryFeeAmount: string;
  totalAmount: string;
  specialInstructions: string | null;
  items: PublicOrderItemSummary[];
  statusHistory: PublicOrderStatusHistoryEntry[];
  upiPayment: {
    upiId: string;
    payeeName: string;
    amount: string;
    currency: string;
    transactionNote: string;
    intentUri: string;
    appLinks: UpiAppPaymentLinks;
  } | null;
  isAdvanceOrder: boolean;
  scheduledFor: string | null;
  latestUtrClaim: string | null;
  createdAt: string;
}

export interface UpiClaimPayload {
  orderId: string;
  orderNumber: string;
  trackingToken: string;
  paymentStatus: OrderPaymentStatus;
  transactionStatus: PaymentTxStatus;
  utrReference: string | null;
  verificationNotice: string;
}

export const DELIVERY_PARTNER_CODES = [
  'PORTER',
  'RAPIDO',
  'UBER',
  'SELF',
  'OTHER',
] as const;
export type DeliveryPartnerCode = (typeof DELIVERY_PARTNER_CODES)[number];

export const ORDER_CORRECTION_TYPES = [
  'REFUND',
  'PRICE_ADJUSTMENT',
  'ITEM_ADJUSTMENT',
] as const;
export type OrderCorrectionType = (typeof ORDER_CORRECTION_TYPES)[number];

export const REMINDER_STATUSES = ['PENDING', 'SENT', 'DISMISSED'] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export interface OrderDeliveryDispatchDto {
  id: string;
  deliveryPartner: DeliveryPartnerCode;
  bookingReference: string;
  riderName: string | null;
  riderPhone: string | null;
  trackingUrl: string | null;
  estimatedPartnerCost: string | null;
  notes: string | null;
  dispatchedAt: string;
}

export interface OrderCorrectionDto {
  id: string;
  correctionType: OrderCorrectionType;
  amount: string;
  reason: string;
  createdByUserId: string | null;
  createdAt: string;
}

export interface BranchOrderDetail {
  id: string;
  restaurantId: string;
  branchId: string;
  orderNumber: string;
  trackingToken: string;
  customerName: string;
  customerPhone: string;
  orderChannel: OrderChannel;
  orderType: OrderType;
  status: OrderStatus;
  paymentMethod: OrderPaymentMethod;
  paymentStatus: OrderPaymentStatus;
  subtotalAmount: string;
  deliveryFeeAmount: string;
  totalAmount: string;
  deliveryDistanceMeters: number | null;
  deliveryAddressSnapshot: Record<string, unknown> | null;
  specialInstructions: string | null;
  isAdvanceOrder: boolean;
  scheduledFor: string | null;
  items: PublicOrderItemSummary[];
  statusHistory: PublicOrderStatusHistoryEntry[];
  latestPayment: {
    id: string;
    status: PaymentTxStatus;
    upiVpaSnapshot: string | null;
    utrNumber: string | null;
    customerSubmittedAt: string | null;
    verifiedAt: string | null;
    rejectionReason: string | null;
  } | null;
  deliveryDispatch: OrderDeliveryDispatchDto | null;
  corrections: OrderCorrectionDto[];
  createdAt: string;
  updatedAt: string;
}

export interface BranchCustomerDto {
  id: string;
  fullName: string;
  phone: string;
  ordersCount: number;
  lastOrderAt: string | null;
  createdAt: string;
  addresses: Array<{
    id: string;
    addressLine: string;
    landmark: string | null;
  }>;
}

export interface BranchCustomerList {
  items: BranchCustomerDto[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdvanceOrderReminderDto {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  scheduledFor: string | null;
  remindAt: string;
  status: ReminderStatus;
  sentAt: string | null;
}

export interface PayrollPreviewEntryDto {
  staffProfileId: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  salaryType: 'MONTHLY' | 'DAILY' | 'HOURLY';
  baseSalaryRate: string;
  days: { present: number; halfDay: number; absent: number; leave: number; unmarked: number };
  overtimeMinutes: number;
  baseSalary: string;
  overtimePay: string;
  deductions: string;
  bonuses: string;
  advancesDeducted: string;
  /** Whether this person should be ticked by default. */
  include: boolean;
  warnings: string[];
}

export interface PayrollPreviewDto {
  periodStart: string;
  periodEnd: string;
  overtimeMultiplier: number;
  hoursPerDay: number;
  existingRun: { id: string; status: 'DRAFT' | 'FINALIZED' | 'PAID'; totalNet: string } | null;
  movedToOtherBranch: string[];
  entries: PayrollPreviewEntryDto[];
}
