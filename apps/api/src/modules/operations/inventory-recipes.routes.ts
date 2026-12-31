import { Router } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  createInventoryItemSchema,
  createMenuItemSchema,
  createPurchaseOrderSchema,
  createSupplierSchema,
  paginationQuerySchema,
  recordInventoryMovementSchema,
  recordSupplierPaymentSchema,
  upsertRecipeSchema,
  uuidSchema,
} from '@restora/shared-validation';
import type { InventoryUnit } from '@restora/shared-types';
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
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';
import { validateRequest } from '../../middleware/validate.js';
import { writeAuditLog } from '../audit-logs/audit.service.js';
import { convertUnitQuantity } from './accounting.service.js';

const restaurantParamsSchema = z.object({ restaurantId: uuidSchema });
const branchParamsSchema = z.object({
  restaurantId: uuidSchema,
  branchId: uuidSchema,
});
const purchaseParamsSchema = branchParamsSchema.extend({
  purchaseId: uuidSchema,
});

export function createInventoryRecipesRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();
  router.use(authMiddleware.requireAuth);

  // Inventory Items & Stock Valuation
  router.get(
    '/:restaurantId/branches/:branchId/inventory',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('inventory:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const items = await prisma.inventoryItem.findMany({
        where: { restaurantId, branchId },
        orderBy: { name: 'asc' },
      });

      let totalValuation = new Prisma.Decimal(0);
      const enriched = items.map((item) => {
        const valuation = item.currentStock.mul(item.averageUnitCost);
        totalValuation = totalValuation.plus(valuation);
        return {
          ...item,
          lowStockAlert: item.currentStock.lte(item.reorderLevel),
          stockValuation: valuation.toFixed(2),
        };
      });

      sendSuccess(res, 200, {
        items: enriched,
        totalStockValuation: totalValuation.toFixed(2),
      });
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/inventory',
    validateRequest({
      params: branchParamsSchema,
      body: createInventoryItemSchema,
    }),
    authMiddleware.requireBranchPermission('inventory:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const opening = new Prisma.Decimal(req.body.openingStock);
      const unitCost = new Prisma.Decimal(req.body.initialUnitCost);

      const created = await prisma.$transaction(async (tx) => {
        const item = await tx.inventoryItem.create({
          data: {
            restaurantId,
            branchId,
            sku: req.body.sku,
            name: req.body.name,
            unit: req.body.unit,
            openingStock: opening,
            currentStock: opening,
            reorderLevel: new Prisma.Decimal(req.body.reorderLevel),
            averageUnitCost: unitCost,
          },
        });

        if (opening.gt(0)) {
          await tx.inventoryLedger.create({
            data: {
              restaurantId,
              branchId,
              inventoryItemId: item.id,
              movementType: 'OPENING',
              quantityDelta: opening,
              unitCostSnapshot: unitCost,
              totalCostSnapshot: opening.mul(unitCost),
              referenceType: 'opening_stock',
              referenceId: item.id,
              notes: 'Initial opening stock',
              createdByUserId: req.auth!.user.id,
            },
          });
        }

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'INVENTORY_ITEM_CREATED',
          entityType: 'inventory_item',
          entityId: item.id,
          afterJson: { sku: item.sku, name: item.name, openingStock: opening.toString() },
          ...meta,
        });

        return item;
      });

      sendSuccess(res, 201, created);
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/inventory/movements',
    validateRequest({
      params: branchParamsSchema,
      body: recordInventoryMovementSchema,
    }),
    authMiddleware.requireBranchPermission('inventory:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      if (req.body.movementType === 'PURCHASE') {
        throw new ValidationError(
          'Use Purchase Orders endpoint to record supplier purchases'
        );
      }

      const result = await prisma.$transaction(async (tx) => {
        const item = await tx.inventoryItem.findFirst({
          where: { id: req.body.inventoryItemId, restaurantId, branchId },
        });
        if (!item) throw new NotFoundError('Inventory item not found in branch');

        const qty = new Prisma.Decimal(req.body.quantity);
        const isOut =
          req.body.movementType === 'CONSUMPTION' ||
          req.body.movementType === 'WASTAGE' ||
          (req.body.movementType === 'ADJUSTMENT' && req.body.direction === 'OUT');
        const delta = isOut ? qty.neg() : qty;
        const nextStock = item.currentStock.plus(delta);

        if (nextStock.lt(0)) {
          throw new ConflictError(
            'CONFLICT',
            `Insufficient stock for ${item.name} (available: ${item.currentStock.toString()})`
          );
        }

        const unitCost =
          req.body.unitCost !== undefined
            ? new Prisma.Decimal(req.body.unitCost)
            : item.averageUnitCost;
        const totalCost = qty.mul(unitCost);

        const ledger = await tx.inventoryLedger.create({
          data: {
            restaurantId,
            branchId,
            inventoryItemId: item.id,
            movementType: req.body.movementType,
            quantityDelta: delta,
            unitCostSnapshot: unitCost,
            totalCostSnapshot: totalCost,
            referenceType: 'manual_movement',
            notes: req.body.notes ?? null,
            createdByUserId: req.auth!.user.id,
          },
        });

        const updatedItem = await tx.inventoryItem.update({
          where: { id: item.id },
          data: { currentStock: nextStock },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'INVENTORY_MOVEMENT_RECORDED',
          entityType: 'inventory_ledger',
          entityId: ledger.id,
          afterJson: {
            itemId: item.id,
            movementType: req.body.movementType,
            delta: delta.toString(),
          },
          ...meta,
        });

        return { ledger, item: updatedItem };
      });

      sendSuccess(res, 201, result);
    })
  );

  router.get(
    '/:restaurantId/branches/:branchId/inventory/ledger',
    validateRequest({
      params: branchParamsSchema,
      query: paginationQuerySchema,
    }),
    authMiddleware.requireBranchPermission('inventory:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const { page, limit } = req.query as unknown as { page: number; limit: number };

      const [entries, total] = await Promise.all([
        prisma.inventoryLedger.findMany({
          where: { restaurantId, branchId },
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { createdAt: 'desc' },
          include: {
            inventoryItem: { select: { id: true, sku: true, name: true, unit: true } },
          },
        }),
        prisma.inventoryLedger.count({ where: { restaurantId, branchId } }),
      ]);

      sendSuccess(res, 200, entries, {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    })
  );

  // Suppliers
  router.get(
    '/:restaurantId/branches/:branchId/suppliers',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('supplier:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const suppliers = await prisma.supplier.findMany({
        where: { restaurantId, branchId },
        orderBy: { name: 'asc' },
      });
      sendSuccess(res, 200, suppliers);
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/suppliers',
    validateRequest({
      params: branchParamsSchema,
      body: createSupplierSchema,
    }),
    authMiddleware.requireBranchPermission('supplier:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const supplier = await prisma.$transaction(async (tx) => {
        const created = await tx.supplier.create({
          data: {
            restaurantId,
            branchId,
            name: req.body.name,
            contactName: req.body.contactName ?? null,
            phone: req.body.phone,
            email: req.body.email ?? null,
            gstNumber: req.body.gstNumber ?? null,
            address: req.body.address ?? null,
          },
        });
        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'SUPPLIER_CREATED',
          entityType: 'supplier',
          entityId: created.id,
          afterJson: { name: created.name },
          ...meta,
        });
        return created;
      });

      sendSuccess(res, 201, supplier);
    })
  );

  // Purchase Orders & Automatic Stock + Weighted Avg Cost Updates
  router.get(
    '/:restaurantId/branches/:branchId/purchases',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('purchase:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const purchases = await prisma.purchaseOrder.findMany({
        where: { restaurantId, branchId },
        orderBy: [{ purchaseDate: 'desc' }, { createdAt: 'desc' }],
        include: {
          supplier: { select: { id: true, name: true, phone: true } },
          items: {
            include: {
              inventoryItem: { select: { id: true, sku: true, name: true, unit: true } },
            },
          },
          payments: { orderBy: { paymentDate: 'desc' } },
        },
      });
      sendSuccess(res, 200, purchases);
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/purchases',
    validateRequest({
      params: branchParamsSchema,
      body: createPurchaseOrderSchema,
    }),
    authMiddleware.requireBranchPermission('purchase:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const po = await prisma.$transaction(async (tx) => {
        const supplier = await tx.supplier.findFirst({
          where: { id: req.body.supplierId, restaurantId, branchId },
        });
        if (!supplier) throw new NotFoundError('Supplier not found in branch');

        let totalAmount = new Prisma.Decimal(0);
        const lineCreates: Array<{
          inventoryItemId: string;
          quantity: Prisma.Decimal;
          unitPrice: Prisma.Decimal;
          lineTotal: Prisma.Decimal;
        }> = [];

        for (const itemInput of req.body.items as Array<{
          inventoryItemId: string;
          quantity: number;
          unitPrice: number;
        }>) {
          const inv = await tx.inventoryItem.findFirst({
            where: { id: itemInput.inventoryItemId, restaurantId, branchId },
          });
          if (!inv) {
            throw new NotFoundError('Inventory item not found in branch');
          }

          const qty = new Prisma.Decimal(itemInput.quantity);
          const unitPrice = new Prisma.Decimal(itemInput.unitPrice);
          const lineTotal = qty.mul(unitPrice);
          totalAmount = totalAmount.plus(lineTotal);

          // Weighted average cost update
          const existingValue = inv.currentStock.mul(inv.averageUnitCost);
          const nextStock = inv.currentStock.plus(qty);
          const nextAvgCost = nextStock.gt(0)
            ? existingValue.plus(lineTotal).div(nextStock)
            : unitPrice;

          await tx.inventoryItem.update({
            where: { id: inv.id },
            data: {
              currentStock: nextStock,
              averageUnitCost: nextAvgCost.toDecimalPlaces(2),
            },
          });

          await tx.inventoryLedger.create({
            data: {
              restaurantId,
              branchId,
              inventoryItemId: inv.id,
              movementType: 'PURCHASE',
              quantityDelta: qty,
              unitCostSnapshot: unitPrice,
              totalCostSnapshot: lineTotal,
              referenceType: 'purchase_order',
              referenceId: req.body.invoiceNumber,
              notes: `Supplier invoice ${req.body.invoiceNumber}`,
              createdByUserId: req.auth!.user.id,
            },
          });

          lineCreates.push({
            inventoryItemId: inv.id,
            quantity: qty,
            unitPrice,
            lineTotal,
          });
        }

        const paidAmt = new Prisma.Decimal(req.body.paidAmount ?? 0);
        if (paidAmt.gt(totalAmount)) {
          throw new ValidationError('Paid amount cannot exceed purchase invoice total');
        }
        const outstanding = totalAmount.minus(paidAmt);
        const paymentStatus = outstanding.eq(0)
          ? 'PAID'
          : paidAmt.gt(0)
          ? 'PARTIAL'
          : 'UNPAID';

        const createdPo = await tx.purchaseOrder.create({
          data: {
            restaurantId,
            branchId,
            supplierId: supplier.id,
            invoiceNumber: req.body.invoiceNumber,
            purchaseDate: new Date(`${req.body.purchaseDate}T00:00:00.000Z`),
            totalAmount,
            paidAmount: paidAmt,
            outstandingAmount: outstanding,
            paymentStatus,
            notes: req.body.notes ?? null,
            createdByUserId: req.auth!.user.id,
            items: { create: lineCreates },
            ...(paidAmt.gt(0)
              ? {
                  payments: {
                    create: {
                      restaurantId,
                      branchId,
                      amount: paidAmt,
                      paymentDate: new Date(`${req.body.purchaseDate}T00:00:00.000Z`),
                      paymentMethod: req.body.paymentMethod,
                      notes: 'Initial invoice payment',
                      recordedByUserId: req.auth!.user.id,
                    },
                  },
                }
              : {}),
          },
          include: { items: true, payments: true },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'PURCHASE_ORDER_CREATED',
          entityType: 'purchase_order',
          entityId: createdPo.id,
          afterJson: {
            invoiceNumber: createdPo.invoiceNumber,
            totalAmount: totalAmount.toFixed(2),
          },
          ...meta,
        });

        return createdPo;
      });

      sendSuccess(res, 201, po);
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/purchases/:purchaseId/payments',
    validateRequest({
      params: purchaseParamsSchema,
      body: recordSupplierPaymentSchema,
    }),
    authMiddleware.requireBranchPermission('purchase:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const purchaseId = getRouteParam(req, 'purchaseId');
      const meta = extractRequestMeta(req);

      const updated = await prisma.$transaction(async (tx) => {
        const po = await tx.purchaseOrder.findFirst({
          where: { id: purchaseId, restaurantId, branchId },
        });
        if (!po) throw new NotFoundError('Purchase order not found');

        const payAmt = new Prisma.Decimal(req.body.amount);
        if (payAmt.gt(po.outstandingAmount)) {
          throw new ValidationError('Payment exceeds remaining supplier balance');
        }

        const payment = await tx.supplierPayment.create({
          data: {
            restaurantId,
            branchId,
            purchaseOrderId: purchaseId,
            amount: payAmt,
            paymentDate: new Date(`${req.body.paymentDate}T00:00:00.000Z`),
            paymentMethod: req.body.paymentMethod,
            notes: req.body.notes ?? null,
            recordedByUserId: req.auth!.user.id,
          },
        });

        const nextPaid = po.paidAmount.plus(payAmt);
        const nextOutstanding = po.totalAmount.minus(nextPaid);
        const nextPo = await tx.purchaseOrder.update({
          where: { id: purchaseId },
          data: {
            paidAmount: nextPaid,
            outstandingAmount: nextOutstanding,
            paymentStatus: nextOutstanding.eq(0) ? 'PAID' : 'PARTIAL',
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'SUPPLIER_PAYMENT_RECORDED',
          entityType: 'supplier_payment',
          entityId: payment.id,
          afterJson: { purchaseId, amount: payAmt.toFixed(2) },
          ...meta,
        });

        return { payment, purchaseOrder: nextPo };
      });

      sendSuccess(res, 201, updated);
    })
  );

  // Dish Catalog (for Recipes)
  router.get(
    '/:restaurantId/menu-items',
    validateRequest({ params: restaurantParamsSchema }),
    authMiddleware.requireRestaurantScope({ allowSuperAdminNonFinancial: true }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = uuidSchema.safeParse(req.query.branchId);
      const items = await prisma.menuItem.findMany({
        // Shared items, plus one branch's own items when that branch is given
        where: {
          restaurantId,
          isActive: true,
          OR: [{ branchId: null }, ...(branchId.success ? [{ branchId: branchId.data }] : [])],
        },
        orderBy: [{ categoryName: 'asc' }, { name: 'asc' }],
      });
      sendSuccess(res, 200, items);
    })
  );

  router.post(
    '/:restaurantId/menu-items',
    validateRequest({
      params: restaurantParamsSchema,
      body: createMenuItemSchema,
    }),
    authMiddleware.requireRestaurantScope({
      requiredPermission: 'menu.catalog:manage',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const meta = extractRequestMeta(req);

      const created = await prisma.$transaction(async (tx) => {
        const item = await tx.menuItem.create({
          data: {
            restaurantId,
            name: req.body.name,
            categoryName: req.body.categoryName,
            sellingPrice: new Prisma.Decimal(req.body.sellingPrice),
          },
        });
        await writeAuditLog(tx, {
          restaurantId,
          actorUserId: req.auth!.user.id,
          action: 'MENU_ITEM_CREATED',
          entityType: 'menu_item',
          entityId: item.id,
          afterJson: { name: item.name, sellingPrice: item.sellingPrice.toString() },
          ...meta,
        });
        return item;
      });

      sendSuccess(res, 201, created);
    })
  );

  // Recipes & Ingredient Costing
  router.get(
    '/:restaurantId/branches/:branchId/recipes',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('recipe.costing:read_manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const recipes = await prisma.recipe.findMany({
        where: { restaurantId, branchId, menuItem: { isActive: true } },
        include: {
          menuItem: true,
          ingredients: {
            include: {
              inventoryItem: true,
            },
          },
        },
        orderBy: { menuItem: { name: 'asc' } },
      });

      const enriched = recipes.map((r) => {
        let totalCost = new Prisma.Decimal(0);
        const ingredients = r.ingredients.map((ing) => {
          const convertedQty = convertUnitQuantity(
            ing.quantityRequired,
            ing.unit as InventoryUnit,
            ing.inventoryItem.unit as InventoryUnit
          );
          const lineCost = convertedQty.mul(ing.inventoryItem.averageUnitCost);
          totalCost = totalCost.plus(lineCost);
          return {
            id: ing.id,
            inventoryItemId: ing.inventoryItemId,
            inventoryItemName: ing.inventoryItem.name,
            inventoryUnit: ing.inventoryItem.unit,
            averageUnitCost: ing.inventoryItem.averageUnitCost.toFixed(2),
            quantityRequired: ing.quantityRequired.toString(),
            unit: ing.unit,
            ingredientCost: lineCost.toFixed(2),
          };
        });

        const costPerPortion = totalCost.div(r.yieldPortions);
        const sellingPrice = r.menuItem.sellingPrice;
        const marginPct = sellingPrice.gt(0)
          ? sellingPrice.minus(costPerPortion).div(sellingPrice).mul(100)
          : new Prisma.Decimal(0);

        return {
          id: r.id,
          menuItemId: r.menuItemId,
          dishName: r.menuItem.name,
          categoryName: r.menuItem.categoryName,
          sellingPrice: sellingPrice.toFixed(2),
          yieldPortions: r.yieldPortions,
          notes: r.notes,
          totalRecipeCost: totalCost.toFixed(2),
          costPerPortion: costPerPortion.toFixed(2),
          grossMarginPercent: marginPct.toFixed(1),
          ingredients,
        };
      });

      sendSuccess(res, 200, enriched);
    })
  );

  router.put(
    '/:restaurantId/branches/:branchId/recipes',
    validateRequest({
      params: branchParamsSchema,
      body: upsertRecipeSchema,
    }),
    authMiddleware.requireBranchPermission('recipe.costing:read_manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const saved = await prisma.$transaction(async (tx) => {
        const menuItem = await tx.menuItem.findFirst({
          where: {
            id: req.body.menuItemId,
            restaurantId,
            isActive: true,
            OR: [{ branchId: null }, { branchId }],
          },
        });
        if (!menuItem) throw new NotFoundError('Dish not found in restaurant');

        const ingredientsInput = req.body.ingredients as Array<{
          inventoryItemId: string;
          quantityRequired: number;
          unit: InventoryUnit;
        }>;

        for (const ing of ingredientsInput) {
          const inv = await tx.inventoryItem.findFirst({
            where: { id: ing.inventoryItemId, restaurantId, branchId },
          });
          if (!inv) throw new NotFoundError('Ingredient inventory item not found in branch');
          // Validate unit compatibility eagerly
          convertUnitQuantity(
            new Prisma.Decimal(ing.quantityRequired),
            ing.unit,
            inv.unit as InventoryUnit
          );
        }

        const recipe = await tx.recipe.upsert({
          where: {
            branchId_menuItemId: {
              branchId,
              menuItemId: req.body.menuItemId,
            },
          },
          update: {
            yieldPortions: req.body.yieldPortions,
            notes: req.body.notes ?? null,
          },
          create: {
            restaurantId,
            branchId,
            menuItemId: req.body.menuItemId,
            yieldPortions: req.body.yieldPortions,
            notes: req.body.notes ?? null,
          },
        });

        await tx.recipeIngredient.deleteMany({ where: { recipeId: recipe.id } });
        await tx.recipeIngredient.createMany({
          data: ingredientsInput.map((ing) => ({
            recipeId: recipe.id,
            inventoryItemId: ing.inventoryItemId,
            quantityRequired: new Prisma.Decimal(ing.quantityRequired),
            unit: ing.unit,
          })),
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'RECIPE_SAVED',
          entityType: 'recipe',
          entityId: recipe.id,
          afterJson: {
            menuItemId: req.body.menuItemId,
            ingredientsCount: ingredientsInput.length,
          },
          ...meta,
        });

        return recipe;
      });

      sendSuccess(res, 200, saved);
    })
  );

  return router;
}
