import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import type {
  DeliveryQuoteBranchCandidate,
  DeliveryQuoteResult,
  PublicMenuResponse,
  PublicOrderCreated,
  PublicOrderTracking,
  UpiClaimPayload,
} from '@restora/shared-types';
import {
  deliveryQuoteSchema,
  placeOnlineOrderSchema,
  upiClaimSchema,
} from '@restora/shared-validation';
import { z } from 'zod';
import {
  AppError,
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
import { validateRequest } from '../../middleware/validate.js';
import { writeAuditLog } from '../audit-logs/audit.service.js';
import {
  buildUpiAppLinks,
  buildUpiIntentUri,
  calculateDeliveryFee,
  type RoadRoutingProvider,
} from '../delivery/delivery.service.js';
import { notifyBranchUsers } from '../notifications/notification.service.js';
import type { PushService } from '../notifications/push.service.js';

const restaurantSlugParamsSchema = z.object({
  restaurantSlug: z.string().trim().min(2).max(80),
});

const orderTrackingParamsSchema = z.object({
  restaurantSlug: z.string().trim().min(2).max(80),
  trackingToken: z.string().trim().min(6).max(128),
});

const menuQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
});

function formatMoney(value: unknown): string {
  return Number(value ?? 0).toFixed(2);
}

function generateOrderNumber(restaurantCode: string): string {
  const now = new Date();
  const y = now.getUTCFullYear().toString().slice(-2);
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `${restaurantCode}-${y}${m}${d}-${suffix}`;
}

function generateTrackingToken(): string {
  return randomBytes(16).toString('hex');
}

export function createPublicOrderingRouter(
  prisma: PrismaClient,
  routingProvider: RoadRoutingProvider,
  pushService: PushService
): Router {
  const router = Router();

  // 1. Get public restaurant metadata + active branches accepting online orders
  router.get(
    '/r/:restaurantSlug',
    validateRequest({ params: restaurantSlugParamsSchema }),
    asyncHandler(async (req, res) => {
      const restaurantSlug = getRouteParam(req, 'restaurantSlug');

      const restaurant = await prisma.restaurant.findFirst({
        where: { slug: restaurantSlug, status: 'ACTIVE' },
        include: {
          branches: {
            where: {
              status: 'ACTIVE',
              isAcceptingOnlineOrders: true,
            },
            include: { deliveryConfigs: true },
            orderBy: { name: 'asc' },
          },
        },
      });

      if (!restaurant) {
        throw new NotFoundError('Restaurant not found or inactive');
      }

      sendSuccess(res, 200, {
        id: restaurant.id,
        name: restaurant.name,
        slug: restaurant.slug,
        code: restaurant.code,
        logoUrl: restaurant.logoUrl,
        currencyCode: restaurant.currency,
        timezone: restaurant.timezone,
        activeBranchesCount: restaurant.branches.length,
        branches: restaurant.branches.map((b) => {
          const cfg = b.deliveryConfigs[0] ?? null;
          return {
            id: b.id,
            name: b.name,
            slug: b.slug,
            addressLine1: b.addressLine1,
            addressLine2: b.addressLine2,
            city: b.city,
            state: b.state,
            postalCode: b.postalCode,
            latitude: b.latitude !== null ? Number(b.latitude) : null,
            longitude: b.longitude !== null ? Number(b.longitude) : null,
            isAcceptingOnlineOrders: b.isAcceptingOnlineOrders,
            hasUpiConfigured: Boolean(b.upiVpa),
            deliveryConfig: cfg
              ? {
                  id: cfg.id,
                  branchId: cfg.branchId,
                  isActive: cfg.isActive,
                  perKmRate: formatMoney(cfg.perKmRate),
                  minimumFee: formatMoney(cfg.minimumFee),
                  maxRadiusKm: Number(cfg.maxRadiusKm).toString(),
                  roundingMode: cfg.roundingMode,
                }
              : null,
          };
        }),
      });
    })
  );

  // 2. Get public restaurant menu (with optional branch override resolution)
  router.get(
    '/r/:restaurantSlug/menu',
    validateRequest({ params: restaurantSlugParamsSchema, query: menuQuerySchema }),
    asyncHandler(async (req, res) => {
      const restaurantSlug = getRouteParam(req, 'restaurantSlug');
      const branchId =
        typeof req.query.branchId === 'string' ? req.query.branchId : null;

      const restaurant = await prisma.restaurant.findFirst({
        where: { slug: restaurantSlug, status: 'ACTIVE' },
      });
      if (!restaurant) {
        throw new NotFoundError('Restaurant not found or inactive');
      }

      if (branchId) {
        const branch = await prisma.branch.findFirst({
          where: {
            id: branchId,
            restaurantId: restaurant.id,
            status: 'ACTIVE',
          },
        });
        if (!branch) {
          throw new NotFoundError('Selected branch not found or inactive');
        }
      }

      const [items, overrides] = await Promise.all([
        prisma.menuItem.findMany({
          // Before the branch is known, also list items that only one open branch sells
          where: {
            restaurantId: restaurant.id,
            isActive: true,
            OR: [
              { branchId: null },
              branchId
                ? { branchId }
                : {
                    branch: { status: 'ACTIVE', isAcceptingOnlineOrders: true },
                    branchMenuItems: { none: { isAvailable: false } },
                  },
            ],
          },
          include: { branch: { select: { name: true } } },
          orderBy: [{ categoryName: 'asc' }, { name: 'asc' }],
        }),
        branchId
          ? prisma.branchMenuItem.findMany({
              where: { restaurantId: restaurant.id, branchId },
            })
          : Promise.resolve([]),
      ]);

      const overrideMap = new Map(overrides.map((o) => [o.menuItemId, o]));

      const visibleItems = items
        .filter((item) => {
          const override = overrideMap.get(item.id);
          return override ? override.isAvailable : true;
        })
        .map((item) => {
          const override = overrideMap.get(item.id);
          const effectivePrice =
            override?.priceOverride !== null &&
            override?.priceOverride !== undefined
              ? override.priceOverride
              : item.sellingPrice;
          return {
            id: item.id,
            categoryName: item.categoryName,
            name: item.name,
            description: item.description,
            imageUrl: item.imageUrl,
            foodType: item.foodType,
            price: formatMoney(effectivePrice),
            onlyAtBranchName: item.branch?.name ?? null,
          };
        });

      const categoryCounts = new Map<string, number>();
      for (const item of visibleItems) {
        categoryCounts.set(
          item.categoryName,
          (categoryCounts.get(item.categoryName) ?? 0) + 1
        );
      }

      const payload: PublicMenuResponse = {
        restaurantId: restaurant.id,
        restaurantSlug: restaurant.slug,
        currencyCode: restaurant.currency,
        branchId,
        categories: Array.from(categoryCounts.entries()).map(
          ([name, itemCount]) => ({ name, itemCount })
        ),
        items: visibleItems,
      };

      sendSuccess(res, 200, payload);
    })
  );

  // 3. Calculate nearest eligible active branch + OSRM road-distance delivery quote
  router.post(
    '/r/:restaurantSlug/delivery-quote',
    validateRequest({
      params: restaurantSlugParamsSchema,
      body: deliveryQuoteSchema,
    }),
    asyncHandler(async (req, res) => {
      const restaurantSlug = getRouteParam(req, 'restaurantSlug');
      const { orderType, branchId, latitude, longitude } = req.body;

      const restaurant = await prisma.restaurant.findFirst({
        where: { slug: restaurantSlug, status: 'ACTIVE' },
        include: {
          branches: {
            where: {
              status: 'ACTIVE',
              isAcceptingOnlineOrders: true,
            },
            include: { deliveryConfigs: true },
            orderBy: { name: 'asc' },
          },
        },
      });

      if (!restaurant) {
        throw new NotFoundError('Restaurant not found or inactive');
      }

      if (orderType === 'PICKUP') {
        const chosen = branchId
          ? restaurant.branches.find((b) => b.id === branchId)
          : restaurant.branches[0];

        if (!chosen) {
          throw new NotFoundError(
            'No active branch is currently accepting online pickup orders'
          );
        }

        const result: DeliveryQuoteResult = {
          orderType: 'PICKUP',
          eligible: true,
          selectedBranch: {
            id: chosen.id,
            name: chosen.name,
            slug: chosen.slug,
            addressLine1: chosen.addressLine1,
            city: chosen.city,
            state: chosen.state,
            distanceMeters: null,
            distanceKm: null,
            billableKm: null,
            deliveryFeeAmount: '0.00',
            ruleSnapshot: null,
          },
          candidates: [],
        };
        sendSuccess(res, 200, result);
        return;
      }

      if (typeof latitude !== 'number' || typeof longitude !== 'number') {
        throw new ValidationError(
          'Customer latitude and longitude are required for delivery quotes'
        );
      }

      const eligibleBranches = restaurant.branches.filter((b) => {
        const cfg = b.deliveryConfigs[0];
        return (
          b.latitude !== null &&
          b.longitude !== null &&
          cfg !== undefined &&
          cfg.isActive &&
          Boolean(b.upiVpa)
        );
      });

      if (eligibleBranches.length === 0) {
        const emptyResult: DeliveryQuoteResult = {
          orderType: 'DELIVERY',
          eligible: false,
          selectedBranch: null,
          candidates: [],
        };
        sendSuccess(res, 200, emptyResult);
        return;
      }

      const candidates: DeliveryQuoteBranchCandidate[] = [];
      let bestBranch: (typeof eligibleBranches)[number] | null = null;
      let bestEval: ReturnType<typeof calculateDeliveryFee> | null = null;

      for (const branch of eligibleBranches) {
        const distanceMeters = await routingProvider.getRoadDistanceMeters(
          Number(branch.latitude),
          Number(branch.longitude),
          latitude,
          longitude
        );
        const cfg = branch.deliveryConfigs[0]!;
        const evaluation = calculateDeliveryFee(distanceMeters, {
          perKmRate: Number(cfg.perKmRate),
          minimumFee: Number(cfg.minimumFee),
          maxRadiusKm: Number(cfg.maxRadiusKm),
          roundingMode: cfg.roundingMode,
        });

        candidates.push({
          branchId: branch.id,
          branchName: branch.name,
          branchSlug: branch.slug,
          city: branch.city,
          distanceMeters: evaluation.distanceMeters,
          distanceKm: evaluation.distanceKm,
          billableKm: evaluation.billableKm,
          deliveryFeeAmount: formatMoney(evaluation.deliveryFeeAmount),
          maxRadiusKm: Number(cfg.maxRadiusKm),
          isEligible: evaluation.eligible,
          rejectionReason: evaluation.rejectionReason,
        });

        if (
          evaluation.eligible &&
          (!bestEval || evaluation.distanceMeters < bestEval.distanceMeters)
        ) {
          bestBranch = branch;
          bestEval = evaluation;
        }
      }

      candidates.sort((a, b) => a.distanceMeters - b.distanceMeters);

      const bestCfg = bestBranch?.deliveryConfigs[0] ?? null;
      const quote: DeliveryQuoteResult = {
        orderType: 'DELIVERY',
        eligible: Boolean(bestBranch && bestEval),
        selectedBranch:
          bestBranch && bestEval && bestCfg
            ? {
                id: bestBranch.id,
                name: bestBranch.name,
                slug: bestBranch.slug,
                addressLine1: bestBranch.addressLine1,
                city: bestBranch.city,
                state: bestBranch.state,
                distanceMeters: bestEval.distanceMeters,
                distanceKm: bestEval.distanceKm,
                billableKm: bestEval.billableKm,
                deliveryFeeAmount: formatMoney(bestEval.deliveryFeeAmount),
                ruleSnapshot: {
                  perKmRate: formatMoney(bestCfg.perKmRate),
                  minimumFee: formatMoney(bestCfg.minimumFee),
                  maxRadiusKm: Number(bestCfg.maxRadiusKm).toString(),
                  roundingMode: bestCfg.roundingMode,
                  routingEngine: 'OSRM',
                },
              }
            : null,
        candidates,
      };

      sendSuccess(res, 200, quote);
    })
  );

  // 4. Place online order (UPI only, idempotent, server-computed totals + delivery fee)
  router.post(
    '/r/:restaurantSlug/orders',
    validateRequest({
      params: restaurantSlugParamsSchema,
      body: placeOnlineOrderSchema,
    }),
    asyncHandler(async (req, res) => {
      const restaurantSlug = getRouteParam(req, 'restaurantSlug');
      const meta = extractRequestMeta(req);
      const idempotencyKey = req.header('x-idempotency-key')?.trim() || null;

      if (req.body.paymentMethod !== 'UPI') {
        throw new ValidationError(
          'Online orders accept UPI payments only. Cash on Delivery is not supported.'
        );
      }

      if (req.body.orderType === 'DELIVERY' && !req.body.address) {
        throw new ValidationError(
          'Delivery address and coordinates are required for delivery orders'
        );
      }

      const restaurant = await prisma.restaurant.findFirst({
        where: { slug: restaurantSlug, status: 'ACTIVE' },
        include: {
          branches: {
            where: {
              status: 'ACTIVE',
              isAcceptingOnlineOrders: true,
            },
            include: { deliveryConfigs: true },
            orderBy: { name: 'asc' },
          },
        },
      });

      if (!restaurant) {
        throw new NotFoundError('Restaurant not found or inactive');
      }

      if (idempotencyKey) {
        const existingOrder = await prisma.order.findFirst({
          where: {
            restaurantId: restaurant.id,
            idempotencyKey,
          },
          include: { branch: true },
        });
        if (existingOrder) {
          const amountStr = formatMoney(existingOrder.totalAmount);
          const upiId = existingOrder.branch.upiVpa ?? '';
          const payeeName =
            existingOrder.branch.upiPayeeName ?? existingOrder.branch.name;
          const txNote =
            existingOrder.branch.upiQrNote ??
            `Restora Order ${existingOrder.orderNumber}`;
          const existingPayload: PublicOrderCreated = {
            orderId: existingOrder.id,
            orderNumber: existingOrder.orderNumber,
            trackingToken: existingOrder.trackingToken,
            restaurantName: restaurant.name,
            restaurantSlug: restaurant.slug,
            branchId: existingOrder.branchId,
            branchName: existingOrder.branch.name,
            orderType: existingOrder.orderType,
            status: existingOrder.status,
            paymentMethod: existingOrder.paymentMethod,
            paymentStatus: existingOrder.paymentStatus,
            subtotalAmount: formatMoney(existingOrder.subtotalAmount),
            deliveryFeeAmount: formatMoney(existingOrder.deliveryFeeAmount),
            totalAmount: amountStr,
            deliveryDistanceMeters: existingOrder.deliveryDistanceMeters,
            upiPayment: {
              upiId,
              payeeName,
              amount: amountStr,
              currency: restaurant.currency,
              transactionNote: txNote,
              intentUri: buildUpiIntentUri({
                upiId,
                payeeName,
                amount: amountStr,
                currency: restaurant.currency,
                transactionNote: txNote,
                orderNumber: existingOrder.orderNumber,
              }),
              appLinks: buildUpiAppLinks({
                upiId,
                payeeName,
                amount: amountStr,
                currency: restaurant.currency,
                transactionNote: txNote,
                orderNumber: existingOrder.orderNumber,
              }),
            },
            isAdvanceOrder: existingOrder.isAdvanceOrder,
            scheduledFor: existingOrder.scheduledFor
              ? existingOrder.scheduledFor.toISOString()
              : null,
            createdAt: existingOrder.createdAt.toISOString(),
          };
          sendSuccess(res, 200, existingPayload);
          return;
        }
      }

      const requestedIds = req.body.items.map(
        (i: { menuItemId: string }) => i.menuItemId
      );
      const dbMenuItems = await prisma.menuItem.findMany({
        where: {
          restaurantId: restaurant.id,
          id: { in: requestedIds },
          isActive: true,
        },
      });
      const menuItemMap = new Map(dbMenuItems.map((m) => [m.id, m]));
      if (menuItemMap.size !== new Set(requestedIds).size) {
        throw new ValidationError(
          'One or more selected menu items are unavailable or invalid'
        );
      }

      let selectedBranch: (typeof restaurant.branches)[number] | null = null;
      let deliveryDistanceMeters: number | null = null;
      let deliveryFeeAmount = 0;
      let deliveryRuleSnapshot: Record<string, unknown> | undefined;

      if (req.body.orderType === 'PICKUP') {
        selectedBranch = req.body.branchId
          ? restaurant.branches.find((b) => b.id === req.body.branchId) ?? null
          : restaurant.branches[0] ?? null;

        if (!selectedBranch) {
          throw new NotFoundError(
            'No active branch is currently accepting online pickup orders'
          );
        }
        if (!selectedBranch.upiVpa) {
          throw new ValidationError(
            'Selected branch does not have UPI payments configured yet'
          );
        }
      } else {
        const candidatePool = restaurant.branches.filter((b) => {
          const cfg = b.deliveryConfigs[0];
          return (
            b.latitude !== null &&
            b.longitude !== null &&
            cfg !== undefined &&
            cfg.isActive &&
            Boolean(b.upiVpa)
          );
        });

        if (candidatePool.length === 0) {
          throw new AppError(
            422,
            'DELIVERY_OUT_OF_RANGE',
            'No active branch is currently configured for online delivery'
          );
        }

        let bestEval: ReturnType<typeof calculateDeliveryFee> | null = null;
        for (const branch of candidatePool) {
          const dist = await routingProvider.getRoadDistanceMeters(
            Number(branch.latitude),
            Number(branch.longitude),
            req.body.address!.latitude,
            req.body.address!.longitude
          );
          const cfg = branch.deliveryConfigs[0]!;
          const evalResult = calculateDeliveryFee(dist, {
            perKmRate: Number(cfg.perKmRate),
            minimumFee: Number(cfg.minimumFee),
            maxRadiusKm: Number(cfg.maxRadiusKm),
            roundingMode: cfg.roundingMode,
          });
          if (
            evalResult.eligible &&
            (!bestEval || evalResult.distanceMeters < bestEval.distanceMeters)
          ) {
            selectedBranch = branch;
            bestEval = evalResult;
          }
        }

        if (!selectedBranch || !bestEval) {
          throw new AppError(
            422,
            'DELIVERY_OUT_OF_RANGE',
            'Your delivery address is outside the service radius of all active branches'
          );
        }

        const chosenCfg = selectedBranch.deliveryConfigs[0]!;
        deliveryDistanceMeters = bestEval.distanceMeters;
        deliveryFeeAmount = bestEval.deliveryFeeAmount;
        deliveryRuleSnapshot = {
          perKmRate: Number(chosenCfg.perKmRate),
          minimumFee: Number(chosenCfg.minimumFee),
          maxRadiusKm: Number(chosenCfg.maxRadiusKm),
          roundingMode: chosenCfg.roundingMode,
          distanceMeters: bestEval.distanceMeters,
          billableKm: bestEval.billableKm,
          routingEngine: 'OSRM',
        };
      }

      const branchOverrides = await prisma.branchMenuItem.findMany({
        where: {
          restaurantId: restaurant.id,
          branchId: selectedBranch.id,
          menuItemId: { in: requestedIds },
        },
      });
      const overrideMap = new Map(
        branchOverrides.map((o) => [o.menuItemId, o])
      );

      let subtotalAmount = 0;
      const orderItemsData = req.body.items.map(
        (item: { menuItemId: string; quantity: number }) => {
          const mi = menuItemMap.get(item.menuItemId)!;
          const override = overrideMap.get(item.menuItemId);
          const soldElsewhere = mi.branchId !== null && mi.branchId !== selectedBranch!.id;
          if (soldElsewhere || (override && !override.isAvailable)) {
            throw new ValidationError(
              `"${mi.name}" is currently unavailable at ${selectedBranch!.name}`
            );
          }
          const unitPrice = Number(override?.priceOverride ?? mi.sellingPrice);
          const lineTotal = Number((unitPrice * item.quantity).toFixed(2));
          subtotalAmount += lineTotal;
          return {
            restaurantId: restaurant.id,
            branchId: selectedBranch!.id,
            menuItemId: mi.id,
            itemNameSnapshot: mi.name,
            unitPriceSnapshot: unitPrice,
            quantity: item.quantity,
            lineTotal,
          };
        }
      );

      subtotalAmount = Number(subtotalAmount.toFixed(2));
      const totalAmount = Number(
        (subtotalAmount + deliveryFeeAmount).toFixed(2)
      );
      const orderNumber = generateOrderNumber(restaurant.code);
      const trackingToken = generateTrackingToken();
      const upiId = selectedBranch.upiVpa!;
      const payeeName = selectedBranch.upiPayeeName ?? selectedBranch.name;
      const txNote =
        selectedBranch.upiQrNote ?? `Restora Order ${orderNumber}`;
      const intentUri = buildUpiIntentUri({
        upiId,
        payeeName,
        amount: formatMoney(totalAmount),
        currency: restaurant.currency,
        transactionNote: txNote,
        orderNumber,
      });

      const scheduledForDate = req.body.scheduledFor
        ? new Date(req.body.scheduledFor)
        : null;
      const isAdvanceOrder = Boolean(scheduledForDate);
      if (scheduledForDate && scheduledForDate.getTime() <= Date.now()) {
        throw new ValidationError(
          'Scheduled advance order date and time must be in the future'
        );
      }

      const created = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.upsert({
          where: {
            branchId_phone: {
              branchId: selectedBranch!.id,
              phone: req.body.customerPhone,
            },
          },
          update: {
            fullName: req.body.customerName,
          },
          create: {
            restaurantId: restaurant.id,
            branchId: selectedBranch!.id,
            fullName: req.body.customerName,
            phone: req.body.customerPhone,
          },
        });

        if (req.body.orderType === 'DELIVERY' && req.body.address) {
          const fullAddressLine = [
            req.body.address.addressLine1,
            req.body.address.addressLine2,
            `${req.body.address.city}, ${req.body.address.state} ${req.body.address.postalCode}`,
          ]
            .filter(Boolean)
            .join(', ');

          await tx.customerAddress.create({
            data: {
              restaurantId: restaurant.id,
              branchId: selectedBranch!.id,
              customerId: customer.id,
              addressLine: fullAddressLine.slice(0, 300),
              landmark: req.body.address.landmark ?? null,
              latitude: req.body.address.latitude,
              longitude: req.body.address.longitude,
            },
          });
        }

        const order = await tx.order.create({
          data: {
            restaurantId: restaurant.id,
            branchId: selectedBranch!.id,
            customerId: customer.id,
            orderNumber,
            trackingToken,
            idempotencyKey,
            orderChannel: 'ONLINE',
            orderType: req.body.orderType,
            status: 'NEW',
            paymentMethod: 'UPI',
            paymentStatus: 'PENDING',
            customerNameSnapshot: req.body.customerName,
            customerPhoneSnapshot: req.body.customerPhone,
            deliveryAddressSnapshot: req.body.address
              ? req.body.address
              : undefined,
            deliveryDistanceMeters,
            deliveryFeeAmount,
            deliveryRuleSnapshot: deliveryRuleSnapshot as never,
            subtotalAmount,
            totalAmount,
            specialInstructions: req.body.notes ?? null,
            isAdvanceOrder,
            scheduledFor: scheduledForDate,
            items: {
              create: orderItemsData,
            },
            statusHistory: {
              create: {
                restaurantId: restaurant.id,
                branchId: selectedBranch!.id,
                fromStatus: null,
                toStatus: 'NEW',
                notes: 'Online order submitted by customer',
              },
            },
            payments: {
              create: {
                restaurantId: restaurant.id,
                branchId: selectedBranch!.id,
                method: 'UPI',
                amount: totalAmount,
                upiVpaSnapshot: upiId,
                status: 'INITIATED',
              },
            },
          },
        });

        if (isAdvanceOrder && scheduledForDate) {
          const remindAtMs = Math.max(
            Date.now(),
            scheduledForDate.getTime() - 60 * 60 * 1000
          );
          await tx.advanceOrderReminder.create({
            data: {
              restaurantId: restaurant.id,
              branchId: selectedBranch!.id,
              orderId: order.id,
              remindAt: new Date(remindAtMs),
              status: 'PENDING',
            },
          });
        }

        await notifyBranchUsers(tx, {
          restaurantId: restaurant.id,
          branchId: selectedBranch!.id,
          type: isAdvanceOrder ? 'ADVANCE_ORDER_NEW' : 'ORDER_NEW',
          title: `${isAdvanceOrder ? 'Advance ' : ''}Order #${order.orderNumber} received`,
          body: `${req.body.customerName} placed a ₹${formatMoney(totalAmount)} ${req.body.orderType.toLowerCase()} order.`,
          metadataJson: {
            orderId: order.id,
            orderNumber: order.orderNumber,
            orderType: order.orderType,
            isAdvanceOrder,
          },
        });

        await writeAuditLog(tx, {
          restaurantId: restaurant.id,
          branchId: selectedBranch!.id,
          action: 'ORDER_CREATED_ONLINE',
          entityType: 'order',
          entityId: order.id,
          afterJson: {
            orderNumber: order.orderNumber,
            orderType: order.orderType,
            totalAmount: formatMoney(order.totalAmount),
            deliveryFeeAmount: formatMoney(order.deliveryFeeAmount),
            paymentStatus: order.paymentStatus,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          correlationId: meta.correlationId,
        });

        return order;
      });

      // Shown on the lock screen, so it leaves out customer details.
      pushService.notifyBranch({
        restaurantId: restaurant.id,
        branchId: selectedBranch.id,
        permission: 'order.online:read',
        message: {
          title: isAdvanceOrder ? 'New advance order' : 'New order',
          body: `#${created.orderNumber} · ${created.orderType.toLowerCase()} · ₹${formatMoney(created.totalAmount)} · ${selectedBranch.name}`,
          tag: `order-${created.id}`,
          data: {
            type: isAdvanceOrder ? 'ADVANCE_ORDER_NEW' : 'ORDER_NEW',
            orderId: created.id,
            branchId: selectedBranch.id,
          },
        },
      });

      const responsePayload: PublicOrderCreated = {
        orderId: created.id,
        orderNumber: created.orderNumber,
        trackingToken: created.trackingToken,
        restaurantName: restaurant.name,
        restaurantSlug: restaurant.slug,
        branchId: selectedBranch.id,
        branchName: selectedBranch.name,
        orderType: created.orderType,
        status: created.status,
        paymentMethod: created.paymentMethod,
        paymentStatus: created.paymentStatus,
        subtotalAmount: formatMoney(created.subtotalAmount),
        deliveryFeeAmount: formatMoney(created.deliveryFeeAmount),
        totalAmount: formatMoney(created.totalAmount),
        deliveryDistanceMeters: created.deliveryDistanceMeters,
        upiPayment: {
          upiId,
          payeeName,
          amount: formatMoney(created.totalAmount),
          currency: restaurant.currency,
          transactionNote: txNote,
          intentUri,
          appLinks: buildUpiAppLinks({
            upiId,
            payeeName,
            amount: formatMoney(created.totalAmount),
            currency: restaurant.currency,
            transactionNote: txNote,
            orderNumber,
          }),
        },
        isAdvanceOrder: created.isAdvanceOrder,
        scheduledFor: created.scheduledFor
          ? created.scheduledFor.toISOString()
          : null,
        createdAt: created.createdAt.toISOString(),
      };

      sendSuccess(res, 201, responsePayload);
    })
  );

  // 5. Customer says they have paid (moves to CUSTOMER_CLAIMED, never auto-VERIFIED)
  router.post(
    '/r/:restaurantSlug/orders/:trackingToken/upi-claim',
    validateRequest({
      params: orderTrackingParamsSchema,
      body: upiClaimSchema,
    }),
    asyncHandler(async (req, res) => {
      const restaurantSlug = getRouteParam(req, 'restaurantSlug');
      const trackingToken = getRouteParam(req, 'trackingToken');
      const meta = extractRequestMeta(req);

      const restaurant = await prisma.restaurant.findFirst({
        where: { slug: restaurantSlug, status: 'ACTIVE' },
      });
      if (!restaurant) {
        throw new NotFoundError('Restaurant not found or inactive');
      }

      const order = await prisma.order.findFirst({
        where: {
          restaurantId: restaurant.id,
          trackingToken,
        },
        include: {
          payments: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      });

      if (!order) {
        throw new NotFoundError('Order not found');
      }

      if (order.paymentStatus === 'VERIFIED') {
        throw new ConflictError(
          'INVALID_STATE_TRANSITION',
          'Payment for this order is already verified'
        );
      }

      const utrReference: string | null = req.body.utrReference ?? null;
      const claimPayload = (
        claimed: Pick<
          typeof order,
          'id' | 'orderNumber' | 'trackingToken' | 'paymentStatus'
        >
      ): UpiClaimPayload => ({
        orderId: claimed.id,
        orderNumber: claimed.orderNumber,
        trackingToken: claimed.trackingToken,
        paymentStatus: claimed.paymentStatus,
        transactionStatus: 'CUSTOMER_SUBMITTED',
        utrReference,
        verificationNotice: 'Thank you! The branch will confirm your payment shortly.',
      });

      // A repeated tap must not alert the staff again.
      if (order.paymentStatus === 'CUSTOMER_CLAIMED' && !utrReference) {
        sendSuccess(res, 200, claimPayload(order));
        return;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const latestTx = order.payments[0];
        if (latestTx) {
          await tx.paymentTransaction.update({
            where: { id: latestTx.id },
            data: {
              utrNumber: req.body.utrReference,
              status: 'CUSTOMER_SUBMITTED',
              customerSubmittedAt: new Date(),
            },
          });
        } else {
          await tx.paymentTransaction.create({
            data: {
              orderId: order.id,
              restaurantId: restaurant.id,
              branchId: order.branchId,
              method: 'UPI',
              amount: order.totalAmount,
              utrNumber: req.body.utrReference,
              status: 'CUSTOMER_SUBMITTED',
              customerSubmittedAt: new Date(),
            },
          });
        }

        const nextOrder = await tx.order.update({
          where: { id: order.id },
          data: {
            paymentStatus: 'CUSTOMER_CLAIMED',
          },
        });

        await notifyBranchUsers(tx, {
          restaurantId: restaurant.id,
          branchId: order.branchId,
          type: 'ORDER_UPI_CLAIMED',
          title: `Check payment for #${order.orderNumber}`,
          body: `Customer says they paid ₹${formatMoney(order.totalAmount)}${utrReference ? ` (UTR ${utrReference})` : ''}. Confirm it in your bank or UPI app.`,
          metadataJson: {
            orderId: order.id,
            orderNumber: order.orderNumber,
            utrReference,
          },
        });

        await writeAuditLog(tx, {
          restaurantId: restaurant.id,
          branchId: order.branchId,
          action: 'ORDER_UPI_CLAIMED',
          entityType: 'order',
          entityId: order.id,
          afterJson: {
            orderNumber: order.orderNumber,
            utrReference,
            paymentStatus: 'CUSTOMER_CLAIMED',
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          correlationId: meta.correlationId,
        });

        return nextOrder;
      });

      pushService.notifyBranch({
        restaurantId: restaurant.id,
        branchId: order.branchId,
        permission: 'payment.upi:verify',
        message: {
          title: 'Check UPI payment',
          body: `Customer says they paid ₹${formatMoney(updated.totalAmount)} for #${updated.orderNumber}.`,
          tag: `payment-${updated.id}`,
          data: {
            type: 'ORDER_UPI_CLAIMED',
            orderId: updated.id,
            branchId: order.branchId,
          },
        },
      });

      sendSuccess(res, 200, claimPayload(updated));
    })
  );

  // 6. Track order status via public tracking token
  router.get(
    '/r/:restaurantSlug/orders/:trackingToken',
    validateRequest({ params: orderTrackingParamsSchema }),
    asyncHandler(async (req, res) => {
      const restaurantSlug = getRouteParam(req, 'restaurantSlug');
      const trackingToken = getRouteParam(req, 'trackingToken');

      const restaurant = await prisma.restaurant.findFirst({
        where: { slug: restaurantSlug, status: 'ACTIVE' },
      });
      if (!restaurant) {
        throw new NotFoundError('Restaurant not found or inactive');
      }

      const order = await prisma.order.findFirst({
        where: {
          restaurantId: restaurant.id,
          trackingToken,
        },
        include: {
          branch: true,
          items: true,
          statusHistory: { orderBy: { changedAt: 'asc' } },
          payments: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      });

      if (!order) {
        throw new NotFoundError('Order not found');
      }

      const addressJson = order.deliveryAddressSnapshot as
        | { addressLine1?: string; city?: string }
        | null;
      const latestTx = order.payments[0] ?? null;
      const upiId = order.branch.upiVpa ?? '';
      const payeeName = order.branch.upiPayeeName ?? order.branch.name;
      const txNote =
        order.branch.upiQrNote ?? `Restora Order ${order.orderNumber}`;
      const amountStr = formatMoney(order.totalAmount);

      const payload: PublicOrderTracking = {
        orderId: order.id,
        orderNumber: order.orderNumber,
        trackingToken: order.trackingToken,
        restaurantName: restaurant.name,
        restaurantSlug: restaurant.slug,
        branchId: order.branchId,
        branchName: order.branch.name,
        branchCity: order.branch.city,
        orderType: order.orderType,
        status: order.status,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        customerName: order.customerNameSnapshot,
        deliveryAddressLine1: addressJson?.addressLine1 ?? null,
        deliveryCity: addressJson?.city ?? null,
        deliveryDistanceMeters: order.deliveryDistanceMeters,
        subtotalAmount: formatMoney(order.subtotalAmount),
        deliveryFeeAmount: formatMoney(order.deliveryFeeAmount),
        totalAmount: amountStr,
        specialInstructions: order.specialInstructions,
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
        upiPayment:
          order.paymentStatus !== 'VERIFIED' && upiId
            ? {
                upiId,
                payeeName,
                amount: amountStr,
                currency: restaurant.currency,
                transactionNote: txNote,
                intentUri: buildUpiIntentUri({
                  upiId,
                  payeeName,
                  amount: amountStr,
                  currency: restaurant.currency,
                  transactionNote: txNote,
                  orderNumber: order.orderNumber,
                }),
                appLinks: buildUpiAppLinks({
                  upiId,
                  payeeName,
                  amount: amountStr,
                  currency: restaurant.currency,
                  transactionNote: txNote,
                  orderNumber: order.orderNumber,
                }),
              }
            : null,
        isAdvanceOrder: order.isAdvanceOrder,
        scheduledFor: order.scheduledFor
          ? order.scheduledFor.toISOString()
          : null,
        latestUtrClaim: latestTx?.utrNumber ?? null,
        createdAt: order.createdAt.toISOString(),
      };

      sendSuccess(res, 200, payload);
    })
  );

  return router;
}
