import { Router } from 'express';
import type { OrderStatus, OrderType, Prisma, PrismaClient } from '@prisma/client';
import type {
  AdvanceOrderReminderDto,
  BranchOrderDetail,
} from '@restora/shared-types';
import {
  createOrderCorrectionSchema,
  dispatchDeliverySchema,
  updateOrderStatusSchema,
  uuidSchema,
  verifyUpiPaymentSchema,
} from '@restora/shared-validation';
import { z } from 'zod';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../common/errors.js';
import {
  asyncHandler,
  extractRequestMeta,
  getRouteParam,
  sendSuccess,
} from '../../common/http.js';
import { withTenantScope } from '../../db/prisma.js';
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';
import { validateRequest } from '../../middleware/validate.js';
import { writeAuditLog } from '../audit-logs/audit.service.js';
import { notifyBranchUsers } from '../notifications/notification.service.js';

const branchParamsSchema = z.object({
  restaurantId: uuidSchema,
  branchId: uuidSchema,
});

const orderParamsSchema = branchParamsSchema.extend({
  orderId: uuidSchema,
});

const listOrdersQuerySchema = z.object({
  status: z
    .enum(['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'DISPATCHED', 'COMPLETED'])
    .optional(),
  paymentStatus: z
    .enum(['PENDING', 'CUSTOMER_CLAIMED', 'VERIFIED', 'FAILED', 'ADJUSTED'])
    .optional(),
  isAdvanceOrder: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const VALID_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  NEW: ['ACCEPTED'],
  ACCEPTED: ['PREPARING'],
  PREPARING: ['READY'],
  READY: ['DISPATCHED'],
  DISPATCHED: ['COMPLETED'],
  COMPLETED: [],
};

/** Only deliveries are dispatched; pickup orders are completed when the customer collects them. */
function allowedNextStatuses(order: {
  status: OrderStatus;
  orderType: OrderType;
}): OrderStatus[] {
  if (order.status === 'READY' && order.orderType !== 'DELIVERY') {
    return ['COMPLETED'];
  }
  return VALID_TRANSITIONS[order.status] ?? [];
}

function formatMoney(v: unknown): string {
  return Number(v ?? 0).toFixed(2);
}

function serializeBranchOrder(order: {
  id: string;
  restaurantId: string;
  branchId: string;
  orderNumber: string;
  trackingToken: string;
  customerNameSnapshot: string;
  customerPhoneSnapshot: string;
  orderChannel: BranchOrderDetail['orderChannel'];
  orderType: BranchOrderDetail['orderType'];
  status: BranchOrderDetail['status'];
  paymentMethod: BranchOrderDetail['paymentMethod'];
  paymentStatus: BranchOrderDetail['paymentStatus'];
  subtotalAmount: unknown;
  deliveryFeeAmount: unknown;
  totalAmount: unknown;
  deliveryDistanceMeters: number | null;
  deliveryAddressSnapshot: unknown;
  specialInstructions: string | null;
  isAdvanceOrder: boolean;
  scheduledFor: Date | null;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    id: string;
    menuItemId: string;
    itemNameSnapshot: string;
    unitPriceSnapshot: unknown;
    quantity: number;
    lineTotal: unknown;
  }>;
  statusHistory: Array<{
    id: string;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    notes: string | null;
    changedAt: Date;
  }>;
  payments: Array<{
    id: string;
    status: 'INITIATED' | 'CUSTOMER_SUBMITTED' | 'VERIFIED' | 'REJECTED';
    upiVpaSnapshot: string | null;
    utrNumber: string | null;
    customerSubmittedAt: Date | null;
    verifiedAt: Date | null;
    rejectionReason: string | null;
  }>;
  deliveryDispatch: {
    id: string;
    deliveryPartner: 'PORTER' | 'RAPIDO' | 'UBER' | 'SELF' | 'OTHER';
    bookingReference: string;
    riderName: string | null;
    riderPhone: string | null;
    trackingUrl: string | null;
    estimatedPartnerCost: unknown;
    notes: string | null;
    dispatchedAt: Date;
  } | null;
  corrections: Array<{
    id: string;
    correctionType: 'REFUND' | 'PRICE_ADJUSTMENT' | 'ITEM_ADJUSTMENT';
    amount: unknown;
    reason: string;
    createdByUserId: string | null;
    createdAt: Date;
  }>;
}): BranchOrderDetail {
  const latestPayment = order.payments[0] ?? null;
  return {
    id: order.id,
    restaurantId: order.restaurantId,
    branchId: order.branchId,
    orderNumber: order.orderNumber,
    trackingToken: order.trackingToken,
    customerName: order.customerNameSnapshot,
    customerPhone: order.customerPhoneSnapshot,
    orderChannel: order.orderChannel,
    orderType: order.orderType,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    subtotalAmount: formatMoney(order.subtotalAmount),
    deliveryFeeAmount: formatMoney(order.deliveryFeeAmount),
    totalAmount: formatMoney(order.totalAmount),
    deliveryDistanceMeters: order.deliveryDistanceMeters,
    deliveryAddressSnapshot:
      (order.deliveryAddressSnapshot as Record<string, unknown> | null) ?? null,
    specialInstructions: order.specialInstructions,
    isAdvanceOrder: order.isAdvanceOrder,
    scheduledFor: order.scheduledFor ? order.scheduledFor.toISOString() : null,
    items: order.items.map((i) => ({
      id: i.id,
      menuItemId: i.menuItemId,
      itemNameSnapshot: i.itemNameSnapshot,
      unitPriceSnapshot: formatMoney(i.unitPriceSnapshot),
      quantity: i.quantity,
      lineTotal: formatMoney(i.lineTotal),
    })),
    statusHistory: order.statusHistory.map((h) => ({
      id: h.id,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      notes: h.notes,
      changedAt: h.changedAt.toISOString(),
    })),
    latestPayment: latestPayment
      ? {
          id: latestPayment.id,
          status: latestPayment.status,
          upiVpaSnapshot: latestPayment.upiVpaSnapshot,
          utrNumber: latestPayment.utrNumber,
          customerSubmittedAt: latestPayment.customerSubmittedAt
            ? latestPayment.customerSubmittedAt.toISOString()
            : null,
          verifiedAt: latestPayment.verifiedAt
            ? latestPayment.verifiedAt.toISOString()
            : null,
          rejectionReason: latestPayment.rejectionReason,
        }
      : null,
    deliveryDispatch: order.deliveryDispatch
      ? {
          id: order.deliveryDispatch.id,
          deliveryPartner: order.deliveryDispatch.deliveryPartner,
          bookingReference: order.deliveryDispatch.bookingReference,
          riderName: order.deliveryDispatch.riderName,
          riderPhone: order.deliveryDispatch.riderPhone,
          trackingUrl: order.deliveryDispatch.trackingUrl,
          estimatedPartnerCost:
            order.deliveryDispatch.estimatedPartnerCost !== null
              ? formatMoney(order.deliveryDispatch.estimatedPartnerCost)
              : null,
          notes: order.deliveryDispatch.notes,
          dispatchedAt: order.deliveryDispatch.dispatchedAt.toISOString(),
        }
      : null,
    corrections: order.corrections.map((c) => ({
      id: c.id,
      correctionType: c.correctionType,
      amount: formatMoney(c.amount),
      reason: c.reason,
      createdByUserId: c.createdByUserId,
      createdAt: c.createdAt.toISOString(),
    })),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

const ORDER_INCLUDE = {
  items: true,
  statusHistory: { orderBy: { changedAt: 'asc' as const } },
  payments: { orderBy: { createdAt: 'desc' as const }, take: 1 },
  deliveryDispatch: true,
  corrections: { orderBy: { createdAt: 'desc' as const } },
};

export function createOrdersRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();

  // 1. List branch orders (own branch only)
  router.get(
    '/:restaurantId/branches/:branchId/orders',
    validateRequest({
      params: branchParamsSchema,
      query: listOrdersQuerySchema,
    }),
    authMiddleware.requireBranchPermission('order.online:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const { status, paymentStatus, isAdvanceOrder, page, limit } =
        req.query as unknown as z.infer<typeof listOrdersQuerySchema>;

      const where: Prisma.OrderWhereInput = {
        restaurantId,
        branchId,
        ...(status ? { status } : {}),
        ...(paymentStatus ? { paymentStatus } : {}),
        ...(isAdvanceOrder !== undefined ? { isAdvanceOrder } : {}),
      };

      const result = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: false,
        },
        async (tx) => {
          const [rows, total] = await Promise.all([
            tx.order.findMany({
              where,
              include: ORDER_INCLUDE,
              skip: (page - 1) * limit,
              take: limit,
              orderBy: [{ createdAt: 'desc' }],
            }),
            tx.order.count({ where }),
          ]);
          return { rows, total };
        }
      );

      sendSuccess(
        res,
        200,
        result.rows.map(serializeBranchOrder),
        {
          page,
          limit,
          total: result.total,
          totalPages: Math.max(1, Math.ceil(result.total / limit)),
        }
      );
    })
  );

  // 2. Kitchen Display Queue (own branch only: NEW, ACCEPTED, PREPARING, READY)
  router.get(
    '/:restaurantId/branches/:branchId/kitchen/orders',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('order.kitchen:progress'),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');

      const orders = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: false,
        },
        async (tx) =>
          tx.order.findMany({
            where: {
              restaurantId,
              branchId,
              status: { in: ['NEW', 'ACCEPTED', 'PREPARING', 'READY'] },
            },
            include: ORDER_INCLUDE,
            orderBy: [
              { isAdvanceOrder: 'desc' },
              { scheduledFor: 'asc' },
              { createdAt: 'asc' },
            ],
          })
      );

      sendSuccess(res, 200, orders.map(serializeBranchOrder));
    })
  );

  // 3. Get single branch order
  router.get(
    '/:restaurantId/branches/:branchId/orders/:orderId',
    validateRequest({ params: orderParamsSchema }),
    authMiddleware.requireBranchPermission('order.online:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const orderId = getRouteParam(req, 'orderId');

      const order = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: false,
        },
        async (tx) =>
          tx.order.findFirst({
            where: { id: orderId, restaurantId, branchId },
            include: ORDER_INCLUDE,
          })
      );

      if (!order) {
        throw new NotFoundError('Order not found in this branch');
      }

      sendSuccess(res, 200, serializeBranchOrder(order));
    })
  );

  // 4. Advance order status (strict monotonic workflow: NEW -> ACCEPTED -> PREPARING -> READY -> DISPATCHED -> COMPLETED; pickup skips DISPATCHED)
  router.patch(
    '/:restaurantId/branches/:branchId/orders/:orderId/status',
    validateRequest({
      params: orderParamsSchema,
      body: updateOrderStatusSchema,
    }),
    authMiddleware.requireBranchPermission('order.kitchen:progress', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const orderId = getRouteParam(req, 'orderId');
      const meta = extractRequestMeta(req);
      const toStatus = req.body.toStatus as OrderStatus;

      // Accepting/Dispatching/Completing require order.status:accept_dispatch
      if (
        (toStatus === 'ACCEPTED' ||
          toStatus === 'DISPATCHED' ||
          toStatus === 'COMPLETED') &&
        !req.auth!.user.isSuperAdmin
      ) {
        const hasDispatchPerm = req.auth!.assignments.some(
          (a) =>
            a.restaurantId === restaurantId &&
            a.branchId === branchId &&
            a.permissions.has('order.status:accept_dispatch')
        );
        if (!hasDispatchPerm) {
          throw new ValidationError(
            `Transitioning an order to ${toStatus} requires order.status:accept_dispatch permission`
          );
        }
      }

      const updated = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: false,
        },
        async (tx) => {
          const existing = await tx.order.findFirst({
            where: { id: orderId, restaurantId, branchId },
          });
          if (!existing) {
            throw new NotFoundError('Order not found in this branch');
          }

          const allowed = allowedNextStatuses(existing);
          if (!allowed.includes(toStatus)) {
            throw new ConflictError(
              'INVALID_STATE_TRANSITION',
              `Cannot transition order from ${existing.status} to ${toStatus}`
            );
          }

          await tx.orderStatusHistory.create({
            data: {
              restaurantId,
              branchId,
              orderId: existing.id,
              fromStatus: existing.status,
              toStatus,
              actorUserId: req.auth!.user.id,
              notes: req.body.notes ?? null,
            },
          });

          const nextOrder = await tx.order.update({
            where: { id: existing.id },
            data: { status: toStatus },
            include: ORDER_INCLUDE,
          });

          await notifyBranchUsers(tx, {
            restaurantId,
            branchId,
            type: `ORDER_${toStatus}`,
            title: `Order #${existing.orderNumber} → ${toStatus}`,
            body: `Order for ${existing.customerNameSnapshot} moved from ${existing.status} to ${toStatus}.`,
            metadataJson: {
              orderId: existing.id,
              orderNumber: existing.orderNumber,
              fromStatus: existing.status,
              toStatus,
            },
          });

          await writeAuditLog(tx, {
            restaurantId,
            branchId,
            actorUserId: req.auth!.user.id,
            action: 'ORDER_STATUS_UPDATED',
            entityType: 'order',
            entityId: existing.id,
            beforeJson: { status: existing.status },
            afterJson: { status: toStatus, notes: req.body.notes ?? null },
            ...meta,
          });

          return nextOrder;
        }
      );

      sendSuccess(res, 200, serializeBranchOrder(updated));
    })
  );

  // 5. Manual UPI Payment Verification (staff/accountant/owner with payment.upi:verify; never auto-verified)
  router.post(
    '/:restaurantId/branches/:branchId/orders/:orderId/payment-verify',
    validateRequest({
      params: orderParamsSchema,
      body: verifyUpiPaymentSchema,
    }),
    authMiddleware.requireBranchPermission('payment.upi:verify', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const orderId = getRouteParam(req, 'orderId');
      const meta = extractRequestMeta(req);

      const updated = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: true,
        },
        async (tx) => {
          const order = await tx.order.findFirst({
            where: { id: orderId, restaurantId, branchId },
            include: {
              payments: { orderBy: { createdAt: 'desc' }, take: 1 },
            },
          });
          if (!order) {
            throw new NotFoundError('Order not found in this branch');
          }
          if (order.paymentMethod !== 'UPI') {
            throw new ValidationError(
              'Only UPI orders can be verified via UPI payment verification'
            );
          }

          const latestTx = order.payments[0];
          const isVerified = req.body.decision === 'VERIFIED';

          if (latestTx) {
            await tx.paymentTransaction.update({
              where: { id: latestTx.id },
              data: {
                status: isVerified ? 'VERIFIED' : 'REJECTED',
                utrNumber: req.body.utrNumber ?? latestTx.utrNumber,
                verifiedByUserId: req.auth!.user.id,
                verifiedAt: new Date(),
                rejectionReason: isVerified
                  ? null
                  : req.body.reason ?? 'UPI payment not received',
              },
            });
          } else {
            await tx.paymentTransaction.create({
              data: {
                orderId: order.id,
                restaurantId,
                branchId,
                method: 'UPI',
                amount: order.totalAmount,
                status: isVerified ? 'VERIFIED' : 'REJECTED',
                utrNumber: req.body.utrNumber ?? null,
                verifiedByUserId: req.auth!.user.id,
                verifiedAt: new Date(),
                rejectionReason: isVerified
                  ? null
                  : req.body.reason ?? 'UPI payment not received',
              },
            });
          }

          const nextOrder = await tx.order.update({
            where: { id: order.id },
            data: {
              paymentStatus: isVerified ? 'VERIFIED' : 'FAILED',
            },
            include: ORDER_INCLUDE,
          });

          await notifyBranchUsers(tx, {
            restaurantId,
            branchId,
            type: isVerified ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
            title: `Payment ${req.body.decision} for #${order.orderNumber}`,
            body: isVerified
              ? `UPI payment of ₹${formatMoney(order.totalAmount)} verified.`
              : `UPI payment rejected: ${req.body.reason ?? 'Not received'}`,
            metadataJson: {
              orderId: order.id,
              orderNumber: order.orderNumber,
              decision: req.body.decision,
            },
          });

          await writeAuditLog(tx, {
            restaurantId,
            branchId,
            actorUserId: req.auth!.user.id,
            action: isVerified ? 'ORDER_UPI_VERIFIED' : 'ORDER_UPI_REJECTED',
            entityType: 'order',
            entityId: order.id,
            beforeJson: { paymentStatus: order.paymentStatus },
            afterJson: {
              paymentStatus: nextOrder.paymentStatus,
              utrNumber: req.body.utrNumber ?? latestTx?.utrNumber ?? null,
              reason: req.body.reason ?? null,
            },
            ...meta,
          });

          return nextOrder;
        }
      );

      sendSuccess(res, 200, serializeBranchOrder(updated));
    })
  );

  // 6. Manual Delivery Dispatch (Porter / Rapido / Uber / Self; requires READY order)
  router.post(
    '/:restaurantId/branches/:branchId/orders/:orderId/dispatch',
    validateRequest({
      params: orderParamsSchema,
      body: dispatchDeliverySchema,
    }),
    authMiddleware.requireBranchPermission('delivery.assign_track', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const orderId = getRouteParam(req, 'orderId');
      const meta = extractRequestMeta(req);

      const updated = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: false,
        },
        async (tx) => {
          const order = await tx.order.findFirst({
            where: { id: orderId, restaurantId, branchId },
          });
          if (!order) {
            throw new NotFoundError('Order not found in this branch');
          }
          if (order.orderType !== 'DELIVERY') {
            throw new ConflictError(
              'INVALID_STATE_TRANSITION',
              'Pickup orders are not dispatched. Mark the order as collected instead.'
            );
          }
          if (order.status !== 'READY' && order.status !== 'DISPATCHED') {
            throw new ConflictError(
              'INVALID_STATE_TRANSITION',
              `Order must be READY before dispatch (current status: ${order.status})`
            );
          }

          await tx.orderDeliveryDispatch.upsert({
            where: { orderId: order.id },
            update: {
              deliveryPartner: req.body.deliveryPartner,
              bookingReference: req.body.bookingReference,
              riderName: req.body.riderName ?? null,
              riderPhone: req.body.riderPhone ?? null,
              trackingUrl: req.body.trackingUrl ?? null,
              estimatedPartnerCost: req.body.estimatedPartnerCost ?? null,
              notes: req.body.notes ?? null,
              dispatchedByUserId: req.auth!.user.id,
            },
            create: {
              restaurantId,
              branchId,
              orderId: order.id,
              deliveryPartner: req.body.deliveryPartner,
              bookingReference: req.body.bookingReference,
              riderName: req.body.riderName ?? null,
              riderPhone: req.body.riderPhone ?? null,
              trackingUrl: req.body.trackingUrl ?? null,
              estimatedPartnerCost: req.body.estimatedPartnerCost ?? null,
              notes: req.body.notes ?? null,
              dispatchedByUserId: req.auth!.user.id,
            },
          });

          const wasReady = order.status === 'READY';
          if (wasReady) {
            await tx.orderStatusHistory.create({
              data: {
                restaurantId,
                branchId,
                orderId: order.id,
                fromStatus: 'READY',
                toStatus: 'DISPATCHED',
                actorUserId: req.auth!.user.id,
                notes: `Dispatched via ${req.body.deliveryPartner} (${req.body.bookingReference})`,
              },
            });

            await notifyBranchUsers(tx, {
              restaurantId,
              branchId,
              type: 'ORDER_DISPATCHED',
              title: `Order #${order.orderNumber} Dispatched`,
              body: `Booked via ${req.body.deliveryPartner} · Ref: ${req.body.bookingReference}`,
              metadataJson: {
                orderId: order.id,
                orderNumber: order.orderNumber,
                deliveryPartner: req.body.deliveryPartner,
                bookingReference: req.body.bookingReference,
              },
            });
          }

          const nextOrder = await tx.order.update({
            where: { id: order.id },
            data: { status: 'DISPATCHED' },
            include: ORDER_INCLUDE,
          });

          await writeAuditLog(tx, {
            restaurantId,
            branchId,
            actorUserId: req.auth!.user.id,
            action: 'ORDER_DISPATCHED',
            entityType: 'order_delivery_dispatch',
            entityId: order.id,
            afterJson: {
              deliveryPartner: req.body.deliveryPartner,
              bookingReference: req.body.bookingReference,
              riderName: req.body.riderName ?? null,
            },
            ...meta,
          });

          return nextOrder;
        }
      );

      sendSuccess(res, 200, serializeBranchOrder(updated));
    })
  );

  // 7. Auditable Exceptional Order Corrections & Refunds (no casual deletion/cancellation)
  router.post(
    '/:restaurantId/branches/:branchId/orders/:orderId/corrections',
    validateRequest({
      params: orderParamsSchema,
      body: createOrderCorrectionSchema,
    }),
    authMiddleware.requireBranchPermission('order.correction:create_approve', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const orderId = getRouteParam(req, 'orderId');
      const meta = extractRequestMeta(req);

      const correction = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: true,
        },
        async (tx) => {
          const order = await tx.order.findFirst({
            where: { id: orderId, restaurantId, branchId },
          });
          if (!order) {
            throw new NotFoundError('Order not found in this branch');
          }

          const created = await tx.orderCorrection.create({
            data: {
              restaurantId,
              branchId,
              orderId: order.id,
              correctionType: req.body.correctionType,
              amount: req.body.amount,
              reason: req.body.reason,
              createdByUserId: req.auth!.user.id,
            },
          });

          if (req.body.correctionType === 'PRICE_ADJUSTMENT') {
            await tx.order.update({
              where: { id: order.id },
              data: { paymentStatus: 'ADJUSTED' },
            });
          }

          await writeAuditLog(tx, {
            restaurantId,
            branchId,
            actorUserId: req.auth!.user.id,
            action: 'ORDER_CORRECTION_RECORDED',
            entityType: 'order_correction',
            entityId: created.id,
            afterJson: {
              orderId: order.id,
              orderNumber: order.orderNumber,
              correctionType: created.correctionType,
              amount: formatMoney(created.amount),
              reason: created.reason,
            },
            ...meta,
          });

          return created;
        }
      );

      sendSuccess(res, 201, {
        id: correction.id,
        correctionType: correction.correctionType,
        amount: formatMoney(correction.amount),
        reason: correction.reason,
        createdByUserId: correction.createdByUserId,
        createdAt: correction.createdAt.toISOString(),
      });
    })
  );

  // 8. Advance Order Reminders (list & dispatch due reminders)
  router.get(
    '/:restaurantId/branches/:branchId/advance-orders/reminders',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('order.advance:manage'),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');

      const rows = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: false,
        },
        async (tx) =>
          tx.advanceOrderReminder.findMany({
            where: { restaurantId, branchId },
            include: {
              order: {
                select: {
                  orderNumber: true,
                  customerNameSnapshot: true,
                  scheduledFor: true,
                },
              },
            },
            orderBy: { remindAt: 'asc' },
          })
      );

      const payload: AdvanceOrderReminderDto[] = rows.map((r) => ({
        id: r.id,
        orderId: r.orderId,
        orderNumber: r.order.orderNumber,
        customerName: r.order.customerNameSnapshot,
        scheduledFor: r.order.scheduledFor
          ? r.order.scheduledFor.toISOString()
          : null,
        remindAt: r.remindAt.toISOString(),
        status: r.status,
        sentAt: r.sentAt ? r.sentAt.toISOString() : null,
      }));

      sendSuccess(res, 200, payload);
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/advance-orders/process-reminders',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('order.advance:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');

      const processedCount = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: false,
        },
        async (tx) => {
          const due = await tx.advanceOrderReminder.findMany({
            where: {
              restaurantId,
              branchId,
              status: 'PENDING',
              remindAt: { lte: new Date() },
            },
            include: {
              order: {
                select: {
                  id: true,
                  orderNumber: true,
                  customerNameSnapshot: true,
                  scheduledFor: true,
                },
              },
            },
          });

          for (const rem of due) {
            await notifyBranchUsers(tx, {
              restaurantId,
              branchId,
              type: 'ADVANCE_ORDER_REMINDER',
              title: `Advance Order Reminder #${rem.order.orderNumber}`,
              body: `Scheduled order for ${rem.order.customerNameSnapshot} is due soon.`,
              metadataJson: {
                orderId: rem.orderId,
                orderNumber: rem.order.orderNumber,
                scheduledFor: rem.order.scheduledFor?.toISOString() ?? null,
              },
            });

            await tx.advanceOrderReminder.update({
              where: { id: rem.id },
              data: { status: 'SENT', sentAt: new Date() },
            });
          }

          return due.length;
        }
      );

      sendSuccess(res, 200, { processedCount });
    })
  );

  return router;
}
