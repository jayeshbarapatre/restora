import { Router } from 'express';
import { Prisma, type BranchMenuItem, type MenuItem, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { BranchMenuItemDto } from '@restora/shared-types';
import {
  createBranchMenuItemSchema,
  updateBranchMenuItemSchema,
  uuidSchema,
} from '@restora/shared-validation';
import { ConflictError, NotFoundError } from '../../common/errors.js';
import {
  asyncHandler,
  extractRequestMeta,
  getRouteParam,
  sendSuccess,
} from '../../common/http.js';
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';
import { validateRequest } from '../../middleware/validate.js';
import { writeAuditLog } from '../audit-logs/audit.service.js';

const branchParamsSchema = z.object({ restaurantId: uuidSchema, branchId: uuidSchema });
const itemParamsSchema = branchParamsSchema.extend({ menuItemId: uuidSchema });

type Tx = Prisma.TransactionClient;
type ItemWithOverride = MenuItem & { branchMenuItems: BranchMenuItem[] };

function toDto(item: ItemWithOverride): BranchMenuItemDto {
  const override = item.branchMenuItems[0];
  return {
    id: item.id,
    name: item.name,
    categoryName: item.categoryName,
    description: item.description,
    imageUrl: item.imageUrl,
    foodType: item.foodType,
    price: (override?.priceOverride ?? item.sellingPrice).toFixed(2),
    isAvailable: override?.isAvailable ?? true,
    isShared: item.branchId === null,
  };
}

/** Items a branch can sell: the shared ones and its own, never another branch's. */
const branchItemsWhere = (restaurantId: string, branchId: string) => ({
  restaurantId,
  isActive: true,
  OR: [{ branchId: null }, { branchId }],
});

/**
 * The menu of one branch. Nothing here changes what another branch sells: shared items are
 * hidden or repriced for this branch only, and editing the details of a shared item gives the
 * branch its own copy.
 */
export function createBranchMenuRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();
  router.use(authMiddleware.requireAuth);

  const findItem = async (tx: Tx, restaurantId: string, branchId: string, id: string) => {
    const item = await tx.menuItem.findFirst({
      where: { id, ...branchItemsWhere(restaurantId, branchId) },
      include: { branchMenuItems: { where: { branchId } } },
    });
    if (!item) throw new NotFoundError('Menu item not found in this branch');
    return item;
  };

  /** Two items on the same branch menu may not have the same name. */
  const assertNameFree = async (
    tx: Tx,
    restaurantId: string,
    branchId: string,
    name: string,
    exceptId?: string
  ) => {
    const clash = await tx.menuItem.findFirst({
      where: {
        ...branchItemsWhere(restaurantId, branchId),
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
        // An own item always keeps its name; a shared one only while it is on this menu
        AND: {
          OR: [{ branchId }, { branchMenuItems: { none: { branchId, isAvailable: false } } }],
        },
      },
    });
    if (clash) {
      throw new ConflictError('CONFLICT', `"${clash.name}" is already on this branch's menu`);
    }
  };

  const setOverride = (
    tx: Tx,
    item: { id: string; restaurantId: string },
    branchId: string,
    data: { isAvailable?: boolean; priceOverride?: Prisma.Decimal | number | null }
  ) =>
    tx.branchMenuItem.upsert({
      where: { branchId_menuItemId: { branchId, menuItemId: item.id } },
      update: data,
      create: { restaurantId: item.restaurantId, branchId, menuItemId: item.id, ...data },
    });

  router.get(
    '/:restaurantId/branches/:branchId/menu',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('menu.branch_override:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const items = await prisma.menuItem.findMany({
        where: branchItemsWhere(restaurantId, branchId),
        include: { branchMenuItems: { where: { branchId } } },
        orderBy: [{ categoryName: 'asc' }, { name: 'asc' }],
      });
      sendSuccess(res, 200, items.map(toDto));
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/menu',
    validateRequest({ params: branchParamsSchema, body: createBranchMenuItemSchema }),
    authMiddleware.requireBranchPermission('menu.catalog:manage', { writeMode: 'READ_WRITE' }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const { price, ...details } = req.body as z.infer<typeof createBranchMenuItemSchema>;

      const created = await prisma.$transaction(async (tx) => {
        await assertNameFree(tx, restaurantId, branchId, details.name);
        const item = await tx.menuItem.create({
          data: { ...details, restaurantId, branchId, sellingPrice: price },
          include: { branchMenuItems: { where: { branchId } } },
        });
        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'BRANCH_MENU_ITEM_CREATED',
          entityType: 'menu_item',
          entityId: item.id,
          afterJson: { ...toDto(item) },
          ...extractRequestMeta(req),
        });
        return item;
      });
      sendSuccess(res, 201, toDto(created));
    })
  );

  router.patch(
    '/:restaurantId/branches/:branchId/menu/:menuItemId',
    validateRequest({ params: itemParamsSchema, body: updateBranchMenuItemSchema }),
    authMiddleware.requireBranchPermission('menu.catalog:manage', { writeMode: 'READ_WRITE' }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const { price, isAvailable, ...details } = req.body as z.infer<
        typeof updateBranchMenuItemSchema
      >;

      const saved = await prisma.$transaction(async (tx) => {
        const before = await findItem(tx, restaurantId, branchId, getRouteParam(req, 'menuItemId'));
        const detailsChanged = Object.entries(details).some(
          ([key, value]) => value !== undefined && value !== before[key as keyof MenuItem]
        );
        const nextName = details.name ?? before.name;
        const available = isAvailable ?? before.branchMenuItems[0]?.isAvailable ?? true;
        if (available) {
          await assertNameFree(tx, restaurantId, branchId, nextName, before.id);
        }

        let targetId = before.id;
        if (before.branchId === null && detailsChanged) {
          // Shared item: leave it untouched for other branches and give this branch a copy
          const copy = await tx.menuItem.create({
            data: {
              restaurantId,
              branchId,
              name: nextName,
              categoryName: details.categoryName ?? before.categoryName,
              description: details.description !== undefined ? details.description : before.description,
              imageUrl: details.imageUrl !== undefined ? details.imageUrl : before.imageUrl,
              foodType: details.foodType ?? before.foodType,
              sellingPrice: price ?? before.branchMenuItems[0]?.priceOverride ?? before.sellingPrice,
            },
          });
          targetId = copy.id;
          await setOverride(tx, before, branchId, { isAvailable: false });
          if (!available) await setOverride(tx, copy, branchId, { isAvailable: false });
          // This branch's recipe follows the dish it now sells
          await tx.recipe.updateMany({
            where: { restaurantId, branchId, menuItemId: before.id },
            data: { menuItemId: copy.id },
          });
        } else if (before.branchId === null) {
          await setOverride(tx, before, branchId, {
            isAvailable,
            ...(price !== undefined
              ? { priceOverride: before.sellingPrice.equals(price) ? null : price }
              : {}),
          });
        } else {
          await tx.menuItem.update({
            where: { id: before.id },
            data: { ...details, sellingPrice: price },
          });
          if (isAvailable !== undefined || before.branchMenuItems[0]) {
            await setOverride(tx, before, branchId, {
              isAvailable,
              ...(price !== undefined ? { priceOverride: null } : {}),
            });
          }
        }

        const after = await findItem(tx, restaurantId, branchId, targetId);
        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'BRANCH_MENU_ITEM_UPDATED',
          entityType: 'menu_item',
          entityId: after.id,
          beforeJson: { ...toDto(before) },
          afterJson: { ...toDto(after) },
          ...extractRequestMeta(req),
        });
        return after;
      });
      sendSuccess(res, 200, toDto(saved));
    })
  );

  router.delete(
    '/:restaurantId/branches/:branchId/menu/:menuItemId',
    validateRequest({ params: itemParamsSchema }),
    authMiddleware.requireBranchPermission('menu.catalog:manage', { writeMode: 'READ_WRITE' }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');

      const deletedId = await prisma.$transaction(async (tx) => {
        const item = await findItem(tx, restaurantId, branchId, getRouteParam(req, 'menuItemId'));
        if (item.branchId === null) {
          await setOverride(tx, item, branchId, { isAvailable: false });
        } else {
          // Kept inactive because past orders refer to it; renamed so the name can be used again
          await tx.menuItem.update({
            where: { id: item.id },
            data: {
              isActive: false,
              name: `${item.name.slice(0, 72)} (deleted ${item.id})`,
            },
          });
        }
        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'BRANCH_MENU_ITEM_DELETED',
          entityType: 'menu_item',
          entityId: item.id,
          beforeJson: { ...toDto(item) },
          ...extractRequestMeta(req),
        });
        return item.id;
      });
      sendSuccess(res, 200, { id: deletedId });
    })
  );

  return router;
}
