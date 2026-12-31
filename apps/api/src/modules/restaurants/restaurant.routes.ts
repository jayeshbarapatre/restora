import { Router } from 'express';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  createBranchSchema,
  updateRestaurantConfigSchema,
  uuidSchema,
} from '@restora/shared-validation';
import { AuthorizationError, NotFoundError } from '../../common/errors.js';
import {
  asyncHandler,
  extractRequestMeta,
  getRouteParam,
  sendSuccess,
} from '../../common/http.js';
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';
import { validateRequest } from '../../middleware/validate.js';
import { writeAuditLog } from '../audit-logs/audit.service.js';

const restaurantParamsSchema = z.object({
  restaurantId: uuidSchema,
});

const BRANCH_SELECT = {
  id: true,
  restaurantId: true,
  name: true,
  slug: true,
  code: true,
  addressLine1: true,
  addressLine2: true,
  city: true,
  state: true,
  postalCode: true,
  latitude: true,
  longitude: true,
  phone: true,
  status: true,
  isAcceptingOnlineOrders: true,
  upiVpa: true,
  upiPayeeName: true,
  upiQrNote: true,
  createdAt: true,
} satisfies Prisma.BranchSelect;

export function createRestaurantRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();

  router.use(authMiddleware.requireAuth);

  // Explicitly block any consolidated multi-branch financial report attempts
  router.get(
    '/:restaurantId/financials/consolidated',
    validateRequest({ params: restaurantParamsSchema }),
    authMiddleware.rejectConsolidatedFinancials
  );

  router.get(
    '/:restaurantId',
    validateRequest({ params: restaurantParamsSchema }),
    authMiddleware.requireRestaurantScope({ allowSuperAdminNonFinancial: true }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const restaurant = await prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: {
          id: true,
          name: true,
          slug: true,
          code: true,
          logoUrl: true,
          status: true,
          currency: true,
          timezone: true,
          createdAt: true,
        },
      });

      if (!restaurant) {
        throw new NotFoundError('Restaurant not found');
      }

      sendSuccess(res, 200, restaurant);
    })
  );

  router.patch(
    '/:restaurantId',
    validateRequest({
      params: restaurantParamsSchema,
      body: updateRestaurantConfigSchema,
    }),
    authMiddleware.requireRestaurantScope({
      allowSuperAdminNonFinancial: true,
      requiredPermission: 'restaurant.profile:manage',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const meta = extractRequestMeta(req);

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.restaurant.findUnique({
          where: { id: restaurantId },
        });
        if (!existing) {
          throw new NotFoundError('Restaurant not found');
        }

        // Only Super Admin may suspend/archive the restaurant root entity
        if (
          req.body.status !== undefined &&
          req.body.status !== existing.status &&
          !req.auth!.user.isSuperAdmin
        ) {
          throw new AuthorizationError(
            'FORBIDDEN',
            'Only Super Admin can change restaurant lifecycle status'
          );
        }

        const next = await tx.restaurant.update({
          where: { id: restaurantId },
          data: {
            ...(req.body.name !== undefined ? { name: req.body.name } : {}),
            ...(req.body.timezone !== undefined
              ? { timezone: req.body.timezone }
              : {}),
            ...(req.body.currency !== undefined
              ? { currency: req.body.currency }
              : {}),
            ...(req.body.logoUrl !== undefined
              ? { logoUrl: req.body.logoUrl }
              : {}),
            ...(req.body.status !== undefined ? { status: req.body.status } : {}),
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          actorUserId: req.auth!.user.id,
          actorRoleCode: req.auth!.user.isSuperAdmin ? 'SUPER_ADMIN' : null,
          action: 'RESTAURANT_CONFIG_UPDATED',
          entityType: 'restaurant',
          entityId: restaurantId,
          beforeJson: {
            name: existing.name,
            timezone: existing.timezone,
            currency: existing.currency,
            status: existing.status,
          },
          afterJson: {
            name: next.name,
            timezone: next.timezone,
            currency: next.currency,
            status: next.status,
          },
          ...meta,
        });

        return next;
      });

      sendSuccess(res, 200, updated);
    })
  );

  router.get(
    '/:restaurantId/branches',
    validateRequest({ params: restaurantParamsSchema }),
    authMiddleware.requireRestaurantScope({ allowSuperAdminNonFinancial: true }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const auth = req.auth!;
      const search =
        typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const status =
        typeof req.query.status === 'string' ? req.query.status.trim() : '';

      const commonFilters: Prisma.BranchWhereInput = {
        restaurantId,
        ...(status && ['ACTIVE', 'INACTIVE', 'MAINTENANCE', 'ARCHIVED'].includes(status)
          ? { status: status as 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE' | 'ARCHIVED' }
          : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { code: { contains: search, mode: 'insensitive' } },
                { city: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };

      const hasRestaurantWideRole =
        auth.user.isSuperAdmin ||
        auth.assignments.some(
          (a) => a.restaurantId === restaurantId && a.branchId === null
        );

      if (hasRestaurantWideRole) {
        const allBranches = await prisma.branch.findMany({
          where: commonFilters,
          orderBy: { createdAt: 'asc' },
          select: BRANCH_SELECT,
        });
        sendSuccess(res, 200, allBranches);
        return;
      }

      const allowedBranchIds = new Set<string>();
      for (const a of auth.assignments) {
        if (a.restaurantId === restaurantId && a.branchId) {
          allowedBranchIds.add(a.branchId);
        }
      }
      for (const g of auth.crossBranchGrants) {
        if (g.restaurantId === restaurantId) {
          allowedBranchIds.add(g.targetBranchId);
        }
      }
      for (const fg of auth.financialGrants) {
        if (fg.restaurantId === restaurantId) {
          allowedBranchIds.add(fg.branchId);
        }
      }

      const branches = await prisma.branch.findMany({
        where: {
          ...commonFilters,
          id: { in: Array.from(allowedBranchIds) },
        },
        orderBy: { createdAt: 'asc' },
        select: BRANCH_SELECT,
      });

      sendSuccess(res, 200, branches);
    })
  );

  router.post(
    '/:restaurantId/branches',
    validateRequest({
      params: restaurantParamsSchema,
      body: createBranchSchema,
    }),
    authMiddleware.requireRestaurantScope({
      allowSuperAdminNonFinancial: true,
      requiredPermission: 'branch:create_manage',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const meta = extractRequestMeta(req);

      const restaurant = await prisma.restaurant.findUnique({
        where: { id: restaurantId },
      });
      if (!restaurant) {
        throw new NotFoundError('Restaurant not found');
      }

      const canCreate =
        req.auth!.user.isSuperAdmin ||
        req.auth!.assignments.some(
          (a) =>
            a.restaurantId === restaurantId &&
            a.branchId === null &&
            a.permissions.has('branch:create_manage')
        );
      if (!canCreate) {
        throw new AuthorizationError(
          'FORBIDDEN',
          'Creating new branches requires platform or restaurant-level branch management privileges'
        );
      }

      const created = await prisma.$transaction(async (tx) => {
        const branch = await tx.branch.create({
          data: {
            restaurantId,
            name: req.body.name,
            slug: req.body.slug,
            code: req.body.code,
            addressLine1: req.body.addressLine1,
            city: req.body.city,
            state: req.body.state,
            postalCode: req.body.postalCode,
            latitude: req.body.latitude,
            longitude: req.body.longitude,
            phone: req.body.phone,
            upiVpa: req.body.upiVpa ?? null,
            upiPayeeName: req.body.upiPayeeName ?? null,
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId: branch.id,
          actorUserId: req.auth!.user.id,
          actorRoleCode: req.auth!.user.isSuperAdmin ? 'SUPER_ADMIN' : null,
          action: 'BRANCH_CREATED',
          entityType: 'branch',
          entityId: branch.id,
          afterJson: {
            id: branch.id,
            name: branch.name,
            slug: branch.slug,
            code: branch.code,
          },
          ...meta,
        });

        return branch;
      });

      sendSuccess(res, 201, created);
    })
  );

  // Non-financial user directory scoped strictly to authorized branches of this restaurant
  router.get(
    '/:restaurantId/users',
    validateRequest({ params: restaurantParamsSchema }),
    authMiddleware.requireRestaurantScope({ allowSuperAdminNonFinancial: true }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const auth = req.auth!;
      const allowedBranchIds = new Set<string>();
      const isRestaurantWide =
        auth.user.isSuperAdmin ||
        auth.assignments.some(
          (a) => a.restaurantId === restaurantId && a.branchId === null
        );

      for (const a of auth.assignments) {
        if (a.restaurantId === restaurantId && a.branchId) {
          allowedBranchIds.add(a.branchId);
        }
      }

      const assignments = await prisma.userBranchAssignment.findMany({
        where: {
          restaurantId,
          ...(isRestaurantWide
            ? {}
            : { branchId: { in: Array.from(allowedBranchIds) } }),
        },
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              status: true,
              lastLoginAt: true,
            },
          },
          branch: { select: { id: true, name: true, code: true } },
          role: { select: { code: true, name: true } },
        },
      });

      sendSuccess(res, 200, assignments);
    })
  );

  // Candidates inside this restaurant + platform Super Admins for grant pickers
  router.get(
    '/:restaurantId/grant-candidates',
    validateRequest({ params: restaurantParamsSchema }),
    authMiddleware.requireRestaurantScope({ allowSuperAdminNonFinancial: true }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');

      const candidates = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          OR: [
            { isSuperAdmin: true },
            { branchAssignments: { some: { restaurantId, status: 'ACTIVE' } } },
          ],
        },
        orderBy: { fullName: 'asc' },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          isSuperAdmin: true,
        },
      });

      sendSuccess(res, 200, candidates);
    })
  );

  return router;
}
