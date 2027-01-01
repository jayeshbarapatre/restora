import { z } from 'zod';
import {
  ATTENDANCE_STATUSES,
  BRANCH_STATUSES,
  CLIENT_PLATFORMS,
  CROSS_BRANCH_ALLOWED_MODULES,
  DELIVERY_PARTNER_CODES,
  DELIVERY_ROUNDING_MODES,
  EMPLOYMENT_STATUSES,
  EXPENSE_CATEGORIES,
  FOOD_TYPES,
  FINANCIAL_ACCESS_LEVELS,
  INVENTORY_MOVEMENT_TYPES,
  INVENTORY_UNITS,
  ORDER_CORRECTION_TYPES,
  ORDER_PAYMENT_METHODS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  REPORT_PERIODS,
  RESTAURANT_STATUSES,
  ROLE_CODES,
  SALARY_TYPES,
  SALES_CHANNELS,
  USER_STATUSES,
} from '@restora/shared-types';

export const uuidSchema = z.string().uuid('Must be a valid UUID');

export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens');

export const codeSchema = z
  .string()
  .trim()
  .min(2)
  .max(32)
  .regex(/^[A-Z0-9_-]+$/, 'Code must contain uppercase letters, numbers, hyphens, or underscores');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const customerListQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(120).optional(),
});

export const strongPasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one digit')
  .regex(/[^A-Za-z0-9]/, 'Password must include at least one special character');

export const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(160),
  password: z.string().min(1).max(128),
  clientPlatform: z.enum(CLIENT_PLATFORMS).default('ADMIN_WEB'),
  deviceName: z.string().trim().min(1).max(120).optional(),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(32).max(512).optional(),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(32).max(512).optional(),
  allDevices: z.boolean().optional().default(false),
});

export const passwordResetRequestSchema = z.object({
  identifier: z.string().trim().min(3).max(160),
});

export const passwordResetConfirmSchema = z.object({
  token: z.string().trim().min(32).max(256),
  newPassword: strongPasswordSchema,
});

export const createRestaurantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  code: codeSchema,
  timezone: z.string().trim().min(3).max(64).default('Asia/Kolkata'),
  currency: z.string().trim().length(3).default('INR'),
});

export const updateRestaurantConfigSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  timezone: z.string().trim().min(3).max(64).optional(),
  currency: z.string().trim().length(3).optional(),
  logoUrl: z.string().trim().url().max(500).nullable().optional(),
  status: z.enum(RESTAURANT_STATUSES).optional(),
});

export const updateBranchDetailsSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  addressLine1: z.string().trim().min(3).max(200).optional(),
  addressLine2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().min(2).max(80).optional(),
  state: z.string().trim().min(2).max(80).optional(),
  postalCode: z.string().trim().min(3).max(20).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  phone: z.string().trim().min(7).max(20).optional(),
  isAcceptingOnlineOrders: z.boolean().optional(),
  upiVpa: z
    .string()
    .trim()
    .min(5)
    .max(120)
    .regex(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/, 'Invalid UPI VPA format')
    .nullable()
    .optional(),
  upiPayeeName: z.string().trim().min(2).max(120).nullable().optional(),
  upiQrNote: z.string().trim().max(200).nullable().optional(),
});

export const updateBranchStatusSchema = z.object({
  status: z.enum(BRANCH_STATUSES),
  reason: z.string().trim().max(300).optional(),
});

export const updateAssignmentStatusSchema = z.object({
  status: z.enum(USER_STATUSES),
  roleCode: z
    .enum(ROLE_CODES)
    .refine((r) => r !== 'SUPER_ADMIN', {
      message: 'SUPER_ADMIN cannot be assigned inside a branch',
    })
    .optional(),
  isOwner: z.boolean().optional(),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(20).nullable().optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: strongPasswordSchema,
});

export const createBranchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  code: codeSchema,
  addressLine1: z.string().trim().min(3).max(200),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  postalCode: z.string().trim().min(3).max(20),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  phone: z.string().trim().min(7).max(20),
  upiVpa: z
    .string()
    .trim()
    .min(5)
    .max(120)
    .regex(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/, 'Invalid UPI VPA format')
    .optional(),
  upiPayeeName: z.string().trim().min(2).max(120).optional(),
});

export const createUserAssignmentSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160).optional(),
  phone: z.string().trim().min(8).max(20).optional(),
  password: strongPasswordSchema,
  roleCode: z.enum(ROLE_CODES).refine((r) => r !== 'SUPER_ADMIN', {
    message: 'SUPER_ADMIN cannot be assigned inside a branch',
  }),
  isOwner: z.boolean().default(false),
});

export const createCrossBranchGrantSchema = z.object({
  granteeUserId: uuidSchema,
  allowedModules: z
    .array(z.enum(CROSS_BRANCH_ALLOWED_MODULES))
    .min(1, 'At least one allowed non-financial module is required'),
  reason: z.string().trim().min(5).max(300),
  expiresAt: z.string().datetime().optional(),
});

export const createFinancialGrantSchema = z.object({
  granteeUserId: uuidSchema,
  accessLevel: z.enum(FINANCIAL_ACCESS_LEVELS).default('READ_ONLY'),
  reason: z.string().trim().min(5).max(300),
  expiresAt: z.string().datetime().optional(),
});

export const createDailySalesCloseSchema = z.object({
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
  cashSalesTotal: z.number().min(0),
  upiSalesTotal: z.number().min(0),
  declaredCashAmount: z.number().min(0),
  orderCount: z.number().int().min(0),
  notes: z.string().trim().max(500).optional(),
});

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD');

export const createManualSaleSchema = z.object({
  saleDate: isoDateSchema,
  channel: z.enum(SALES_CHANNELS),
  paymentMethod: z.enum(PAYMENT_METHODS),
  grossAmount: z.number().min(0),
  discountAmount: z.number().min(0).default(0),
  refundAmount: z.number().min(0).default(0),
  orderCount: z.number().int().min(1).default(1),
  notes: z.string().trim().max(500).optional(),
});

export const setSalesTargetSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Must be YYYY-MM'),
  targetAmount: z
    .number()
    .min(1, 'Target must be at least ₹1')
    .max(999_999_999, 'Target is too large')
    .refine((n) => Number(n.toFixed(2)) === n, 'Use at most 2 decimal places'),
});

export const createExpenseSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES),
  expenseDate: isoDateSchema,
  amount: z.number().positive('Expense amount must be greater than 0'),
  paymentMethod: z.enum(PAYMENT_METHODS),
  vendorName: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
  receiptImageData: z
    .string()
    .max(1_500_000, 'Receipt image payload too large')
    .refine(
      (v) =>
        v.startsWith('data:image/png;base64,') ||
        v.startsWith('data:image/jpeg;base64,') ||
        v.startsWith('data:image/webp;base64,'),
      'Receipt image must be a valid PNG, JPEG, or WebP data URL'
    )
    .optional(),
});

export const createStaffProfileSchema = z.object({
  employeeCode: codeSchema,
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(20).optional(),
  designation: z.string().trim().min(2).max(80),
  joiningDate: isoDateSchema,
  salaryType: z.enum(SALARY_TYPES),
  baseSalaryRate: z.number().min(0),
});

export const updateStaffProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(7).max(20).nullable().optional(),
  designation: z.string().trim().min(2).max(80).optional(),
  salaryType: z.enum(SALARY_TYPES).optional(),
  baseSalaryRate: z.number().min(0).optional(),
  employmentStatus: z.enum(EMPLOYMENT_STATUSES).optional(),
});

export const transferStaffSchema = z.object({
  toBranchId: uuidSchema,
  effectiveDate: isoDateSchema,
  reason: z.string().trim().max(300).optional(),
});

export const markAttendanceSchema = z.object({
  staffProfileId: uuidSchema,
  attendanceDate: isoDateSchema,
  status: z.enum(ATTENDANCE_STATUSES),
  // Left out: keep what is already saved for that day
  overtimeMinutes: z.number().int().min(0).max(720).optional(),
  notes: z.string().trim().max(300).optional(),
});

export const payrollPreviewQuerySchema = z.object({
  periodStart: isoDateSchema,
  periodEnd: isoDateSchema,
  overtimeMultiplier: z.coerce.number().min(1).max(3).default(1),
});

export const createPayrollRunSchema = z.object({
  periodStart: isoDateSchema,
  periodEnd: isoDateSchema,
  /** Id of the DRAFT run for exactly this period that the caller wants to replace. */
  replaceDraftRunId: uuidSchema.optional(),
  entries: z
    .array(
      z.object({
        staffProfileId: uuidSchema,
        baseSalary: z.number().min(0),
        overtimePay: z.number().min(0).default(0),
        bonuses: z.number().min(0).default(0),
        advancesDeducted: z.number().min(0).default(0),
        deductions: z.number().min(0).default(0),
      })
    )
    .min(1),
});

export const recordPayrollPaymentSchema = z.object({
  amount: z.number().positive(),
  paymentDate: isoDateSchema,
  paymentMethod: z.enum(PAYMENT_METHODS),
  isAdvance: z.boolean().default(false),
  notes: z.string().trim().max(300).optional(),
});

export const createInventoryItemSchema = z.object({
  sku: codeSchema,
  name: z.string().trim().min(2).max(120),
  unit: z.enum(INVENTORY_UNITS),
  openingStock: z.number().min(0).default(0),
  reorderLevel: z.number().min(0).default(0),
  initialUnitCost: z.number().min(0).default(0),
});

export const recordInventoryMovementSchema = z.object({
  inventoryItemId: uuidSchema,
  movementType: z.enum(INVENTORY_MOVEMENT_TYPES),
  quantity: z.number().positive('Quantity must be positive'),
  direction: z.enum(['IN', 'OUT']).optional(),
  unitCost: z.number().min(0).optional(),
  notes: z.string().trim().max(300).optional(),
});

export const createSupplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  contactName: z.string().trim().max(120).optional(),
  phone: z.string().trim().min(7).max(20),
  email: z.string().trim().email().max(160).optional(),
  gstNumber: z.string().trim().max(30).optional(),
  address: z.string().trim().max(300).optional(),
});

export const createPurchaseOrderSchema = z.object({
  supplierId: uuidSchema,
  invoiceNumber: z.string().trim().min(1).max(64),
  purchaseDate: isoDateSchema,
  paidAmount: z.number().min(0).default(0),
  paymentMethod: z.enum(PAYMENT_METHODS).default('CASH'),
  notes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        inventoryItemId: uuidSchema,
        quantity: z.number().positive(),
        unitPrice: z.number().min(0),
      })
    )
    .min(1),
});

export const recordSupplierPaymentSchema = z.object({
  amount: z.number().positive(),
  paymentDate: isoDateSchema,
  paymentMethod: z.enum(PAYMENT_METHODS),
  notes: z.string().trim().max(300).optional(),
});

export const createMenuItemSchema = z.object({
  name: z.string().trim().min(2).max(120),
  categoryName: z.string().trim().min(2).max(80),
  sellingPrice: z.number().min(0),
});

const menuPriceSchema = z
  .number()
  .positive('Price must be greater than 0')
  .max(100_000, 'Price is too large')
  .refine((n) => Number(n.toFixed(2)) === n, 'Use at most 2 decimal places');

const branchMenuItemDetails = {
  name: z.string().trim().min(2).max(120),
  categoryName: z.string().trim().min(2).max(80),
  description: z.string().trim().max(400).nullable().optional(),
  imageUrl: z
    .string()
    .trim()
    .url()
    .max(500)
    .startsWith('https://', 'Photo link must start with https://')
    .nullable()
    .optional(),
  foodType: z.enum(FOOD_TYPES),
};

export const createBranchMenuItemSchema = z.object({
  ...branchMenuItemDetails,
  foodType: branchMenuItemDetails.foodType.default('EGG'),
  price: menuPriceSchema,
});

export const updateBranchMenuItemSchema = z
  .object({ ...branchMenuItemDetails, price: menuPriceSchema, isAvailable: z.boolean() })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to change');

export const upsertRecipeSchema = z.object({
  menuItemId: uuidSchema,
  yieldPortions: z.number().int().min(1).default(1),
  notes: z.string().trim().max(300).optional(),
  ingredients: z
    .array(
      z.object({
        inventoryItemId: uuidSchema,
        quantityRequired: z.number().positive(),
        unit: z.enum(INVENTORY_UNITS),
      })
    )
    .min(1),
});

export const financialReportQuerySchema = z.object({
  period: z.enum(REPORT_PERIODS).default('MONTHLY'),
  date: isoDateSchema.optional(),
  startDate: isoDateSchema.optional(),
  endDate: isoDateSchema.optional(),
});

export const updateDeliveryConfigSchema = z.object({
  isActive: z.boolean().optional(),
  perKmRate: z.number().nonnegative().max(1000).optional(),
  minimumFee: z.number().nonnegative().max(5000).optional(),
  maxRadiusKm: z.number().positive().max(250).optional(),
  roundingMode: z.enum(DELIVERY_ROUNDING_MODES).optional(),
});

export const upsertBranchMenuOverrideSchema = z.object({
  isAvailable: z.boolean().optional(),
  priceOverride: z.number().positive().max(100000).nullable().optional(),
});

export const deliveryQuoteSchema = z.object({
  orderType: z.enum(['DELIVERY', 'PICKUP']).default('DELIVERY'),
  branchId: uuidSchema.optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  subtotalAmount: z.number().nonnegative().optional(),
});

export const placeOnlineOrderSchema = z.object({
  orderType: z.enum(['DELIVERY', 'PICKUP']).default('DELIVERY'),
  paymentMethod: z.enum(ORDER_PAYMENT_METHODS).default('UPI'),
  branchId: uuidSchema.optional(),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/, 'Valid customer phone number is required'),
  customerEmail: z.string().trim().email().max(180).optional(),
  address: z
    .object({
      label: z.string().trim().max(40).optional(),
      addressLine1: z.string().trim().min(4).max(200),
      addressLine2: z.string().trim().max(200).optional(),
      landmark: z.string().trim().max(120).optional(),
      city: z.string().trim().min(2).max(80),
      state: z.string().trim().min(2).max(80).default('Gujarat'),
      postalCode: z.string().trim().min(4).max(16),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
  notes: z.string().trim().max(300).optional(),
  scheduledFor: z.string().datetime().optional(),
  items: z
    .array(
      z.object({
        menuItemId: uuidSchema,
        quantity: z.number().int().min(1).max(50),
        specialInstructions: z.string().trim().max(160).optional(),
      })
    )
    .min(1)
    .max(50),
});

export const upiClaimSchema = z.object({
  /** Customers no longer type a UTR; still accepted from older open pages. */
  utrReference: z
    .string()
    .trim()
    .min(6, 'UTR / UPI reference must be at least 6 characters')
    .max(40, 'UTR / UPI reference must be at most 40 characters')
    .regex(/^[A-Za-z0-9_-]+$/, 'UTR reference must be alphanumeric')
    .optional(),
  customerPhone: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/)
    .optional(),
});

export const updateOrderStatusSchema = z.object({
  toStatus: z.enum(ORDER_STATUSES),
  notes: z.string().trim().max(300).optional(),
});

export const verifyUpiPaymentSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  utrNumber: z.string().trim().min(4).max(64).optional(),
  reason: z.string().trim().max(300).optional(),
});

export const dispatchDeliverySchema = z.object({
  deliveryPartner: z.enum(DELIVERY_PARTNER_CODES),
  bookingReference: z.string().trim().min(2).max(120),
  riderName: z.string().trim().max(120).optional(),
  riderPhone: z.string().trim().max(20).optional(),
  trackingUrl: z.string().trim().url().max(500).optional(),
  estimatedPartnerCost: z.number().nonnegative().max(100000).optional(),
  notes: z.string().trim().max(300).optional(),
});

export const createOrderCorrectionSchema = z.object({
  correctionType: z.enum(ORDER_CORRECTION_TYPES),
  amount: z.number().positive().max(1000000),
  reason: z.string().trim().min(5).max(400),
});
