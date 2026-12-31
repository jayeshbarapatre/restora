import { Router } from 'express';
import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  createCrossBranchGrantSchema,
  createDailySalesCloseSchema,
  createFinancialGrantSchema,
  createUserAssignmentSchema,
  paginationQuerySchema,
  updateAssignmentStatusSchema,
  updateBranchDetailsSchema,
  updateBranchStatusSchema,
  updateDeliveryConfigSchema,
  upsertBranchMenuOverrideSchema,
  uuidSchema,
} from '@restora/shared-validation';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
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
import { hashPassword } from '../auth/password.service.js';

const branchParamsSchema = z.object({
  restaurantId: uuidSchema,
  branchId: uuidSchema,
});

const grantParamsSchema = z.object({
  restaurantId: uuidSchema,
  branchId: uuidSchema,
  grantId: uuidSchema,
});

const assignmentParamsSchema = z.object({
  restaurantId: uuidSchema,
  branchId: uuidSchema,
  assignmentId: uuidSchema,
});

const updateBranchSettingsSchema = z.object({
  isAcceptingOnlineOrders: z.boolean().optional(),
  upiVpa: z
    .string()
    .trim()
    .min(5)
    .max(120)
    .regex(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/)
    .optional(),
  upiPayeeName: z.string().trim().min(2).max(120).optional(),
  upiQrNote: z.string().trim().max(200).optional(),
});

export function createBranchRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();

  router.use(authMiddleware.requireAuth);

  // Non-financial branch profile view (supports CrossBranchViewGrant READ_ONLY)
  router.get(
    '/:restaurantId/branches/:branchId',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('restaurant.profile:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const branch = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: req.auth!.branchAccess?.hasFinancialAccess ?? false,
        },
        (tx) =>
          tx.branch.findFirst({
            where: { id: branchId, restaurantId },
            select: {
              id: true,
              restaurantId: true,
              name: true,
              slug: true,
              code: true,
              addressLine1: true,
              city: true,
              state: true,
              postalCode: true,
              latitude: true,
              longitude: true,
              phone: true,
              status: true,
              isAcceptingOnlineOrders: true,
              upiPayeeName: true,
              createdAt: true,
            },
          })
      );

      if (!branch) {
        throw new NotFoundError('Branch not found');
      }

      sendSuccess(res, 200, branch);
    })
  );

  // Branch full configuration update
  router.patch(
    '/:restaurantId/branches/:branchId',
    validateRequest({
      params: branchParamsSchema,
      body: updateBranchDetailsSchema,
    }),
    authMiddleware.requireBranchPermission('branch:create_manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.branch.findFirst({
          where: { id: branchId, restaurantId },
        });
        if (!existing) {
          throw new NotFoundError('Branch not found');
        }

        const next = await tx.branch.update({
          where: { id: branchId },
          data: {
            ...(req.body.name !== undefined ? { name: req.body.name } : {}),
            ...(req.body.addressLine1 !== undefined
              ? { addressLine1: req.body.addressLine1 }
              : {}),
            ...(req.body.addressLine2 !== undefined
              ? { addressLine2: req.body.addressLine2 }
              : {}),
            ...(req.body.city !== undefined ? { city: req.body.city } : {}),
            ...(req.body.state !== undefined ? { state: req.body.state } : {}),
            ...(req.body.postalCode !== undefined
              ? { postalCode: req.body.postalCode }
              : {}),
            ...(req.body.latitude !== undefined
              ? { latitude: req.body.latitude }
              : {}),
            ...(req.body.longitude !== undefined
              ? { longitude: req.body.longitude }
              : {}),
            ...(req.body.phone !== undefined ? { phone: req.body.phone } : {}),
            ...(req.body.isAcceptingOnlineOrders !== undefined
              ? { isAcceptingOnlineOrders: req.body.isAcceptingOnlineOrders }
              : {}),
            ...(req.body.upiVpa !== undefined ? { upiVpa: req.body.upiVpa } : {}),
            ...(req.body.upiPayeeName !== undefined
              ? { upiPayeeName: req.body.upiPayeeName }
              : {}),
            ...(req.body.upiQrNote !== undefined
              ? { upiQrNote: req.body.upiQrNote }
              : {}),
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'BRANCH_DETAILS_UPDATED',
          entityType: 'branch',
          entityId: branchId,
          beforeJson: { name: existing.name, city: existing.city, upiVpa: existing.upiVpa },
          afterJson: { name: next.name, city: next.city, upiVpa: next.upiVpa },
          ...meta,
        });

        return next;
      });

      sendSuccess(res, 200, updated);
    })
  );

  // Branch Activation, Deactivation, Maintenance, and Archiving
  router.patch(
    '/:restaurantId/branches/:branchId/status',
    validateRequest({
      params: branchParamsSchema,
      body: updateBranchStatusSchema,
    }),
    authMiddleware.requireBranchPermission('branch:create_manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.branch.findFirst({
          where: { id: branchId, restaurantId },
        });
        if (!existing) {
          throw new NotFoundError('Branch not found');
        }

        const nextOnlineOrders =
          req.body.status === 'ACTIVE'
            ? existing.isAcceptingOnlineOrders
            : false;

        const next = await tx.branch.update({
          where: { id: branchId },
          data: {
            status: req.body.status,
            isAcceptingOnlineOrders: nextOnlineOrders,
          },
        });

        const owners = await tx.userBranchAssignment.findMany({
          where: { restaurantId, branchId, isOwner: true, status: 'ACTIVE' },
          select: { userId: true },
        });
        if (owners.length > 0) {
          await tx.notification.createMany({
            data: owners.map((o) => ({
              restaurantId,
              branchId,
              userId: o.userId,
              type: 'BRANCH_STATUS_CHANGED',
              title: `Branch ${existing.name} is now ${req.body.status}`,
              body:
                req.body.reason ??
                `Branch lifecycle status changed from ${existing.status} to ${req.body.status}.`,
            })),
          });
        }

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'BRANCH_STATUS_UPDATED',
          entityType: 'branch',
          entityId: branchId,
          beforeJson: { status: existing.status },
          afterJson: { status: next.status, reason: req.body.reason ?? null },
          ...meta,
        });

        return next;
      });

      sendSuccess(res, 200, updated);
    })
  );

  // Branch Non-Financial Operational Overview
  router.get(
    '/:restaurantId/branches/:branchId/operational-dashboard',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('restaurant.profile:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const now = new Date();

      const [
        branch,
        activeUsersCount,
        ownersCount,
        activeCrossGrantsCount,
        activeFinancialGrantsCount,
        recentAudits,
      ] = await Promise.all([
        prisma.branch.findFirst({
          where: { id: branchId, restaurantId },
          select: {
            id: true,
            name: true,
            code: true,
            status: true,
            isAcceptingOnlineOrders: true,
            city: true,
            upiVpa: true,
          },
        }),
        prisma.userBranchAssignment.count({
          where: { restaurantId, branchId, status: 'ACTIVE' },
        }),
        prisma.userBranchAssignment.count({
          where: { restaurantId, branchId, isOwner: true, status: 'ACTIVE' },
        }),
        prisma.crossBranchViewGrant.count({
          where: {
            restaurantId,
            targetBranchId: branchId,
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
        }),
        prisma.financialAccessGrant.count({
          where: {
            restaurantId,
            branchId,
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
        }),
        prisma.auditLog.findMany({
          where: {
            restaurantId,
            branchId,
            entityType: {
              notIn: [
                'daily_sales_close',
                'expense',
                'payroll_run',
                'purchase_order',
              ],
            },
          },
          take: 8,
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      if (!branch) {
        throw new NotFoundError('Branch not found');
      }

      sendSuccess(res, 200, {
        branch,
        counts: {
          activeUsersCount,
          ownersCount,
          activeCrossGrantsCount,
          activeFinancialGrantsCount,
        },
        recentAudits,
      });
    })
  );

  // Mutating branch settings (blocked for CrossBranchViewGrant via CROSS_BRANCH_WRITE_FORBIDDEN)
  router.patch(
    '/:restaurantId/branches/:branchId/settings',
    validateRequest({
      params: branchParamsSchema,
      body: updateBranchSettingsSchema,
    }),
    authMiddleware.requireBranchPermission('branch.settings:delivery_upi', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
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
          const existing = await tx.branch.findFirst({
            where: { id: branchId, restaurantId },
          });
          if (!existing) {
            throw new NotFoundError('Branch not found');
          }

          const next = await tx.branch.update({
            where: { id: branchId },
            data: {
              isAcceptingOnlineOrders:
                req.body.isAcceptingOnlineOrders ?? existing.isAcceptingOnlineOrders,
              upiVpa: req.body.upiVpa ?? existing.upiVpa,
              upiPayeeName: req.body.upiPayeeName ?? existing.upiPayeeName,
              upiQrNote: req.body.upiQrNote ?? existing.upiQrNote,
            },
          });

          await writeAuditLog(tx, {
            restaurantId,
            branchId,
            actorUserId: req.auth!.user.id,
            action: 'BRANCH_SETTINGS_UPDATED',
            entityType: 'branch',
            entityId: branchId,
            beforeJson: {
              isAcceptingOnlineOrders: existing.isAcceptingOnlineOrders,
              upiVpa: existing.upiVpa,
            },
            afterJson: {
              isAcceptingOnlineOrders: next.isAcceptingOnlineOrders,
              upiVpa: next.upiVpa,
            },
            ...meta,
          });

          return next;
        }
      );

      sendSuccess(res, 200, updated);
    })
  );

  // Branch users & owner list
  router.get(
    '/:restaurantId/branches/:branchId/users',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('user.branch:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');

      const assignments = await prisma.userBranchAssignment.findMany({
        where: { restaurantId, branchId },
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
          role: { select: { code: true, name: true } },
        },
      });

      sendSuccess(res, 200, assignments);
    })
  );

  // Branch user & owner role assignment
  router.post(
    '/:restaurantId/branches/:branchId/users',
    validateRequest({
      params: branchParamsSchema,
      body: createUserAssignmentSchema,
    }),
    authMiddleware.requireBranchPermission('user.branch:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      if (!req.body.email && !req.body.phone) {
        throw new ConflictError(
          'CONFLICT',
          'Either email or phone must be provided for user account creation'
        );
      }

      const role = await prisma.role.findFirst({
        where: { restaurantId: null, code: req.body.roleCode },
      });
      if (!role) {
        throw new NotFoundError(`System role ${req.body.roleCode} not found`);
      }

      const passwordHash = await hashPassword(req.body.password);

      const assignment = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            fullName: req.body.fullName,
            email: req.body.email ? req.body.email.toLowerCase() : null,
            phone: req.body.phone ?? null,
            passwordHash,
            isSuperAdmin: false,
          },
        });

        const createdAssignment = await tx.userBranchAssignment.create({
          data: {
            userId: user.id,
            restaurantId,
            branchId,
            roleId: role.id,
            isOwner: req.body.isOwner || req.body.roleCode === 'BRANCH_OWNER',
            assignedById: req.auth!.user.id,
          },
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                status: true,
              },
            },
            role: { select: { code: true, name: true } },
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'BRANCH_USER_ASSIGNED',
          entityType: 'user_branch_assignment',
          entityId: createdAssignment.id,
          afterJson: {
            userId: user.id,
            roleCode: role.code,
            isOwner: createdAssignment.isOwner,
          },
          ...meta,
        });

        return createdAssignment;
      });

      sendSuccess(res, 201, assignment);
    })
  );

  // Update branch assignment status or role
  router.patch(
    '/:restaurantId/branches/:branchId/users/:assignmentId',
    validateRequest({
      params: assignmentParamsSchema,
      body: updateAssignmentStatusSchema,
    }),
    authMiddleware.requireBranchPermission('user.branch:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const assignmentId = getRouteParam(req, 'assignmentId');
      const meta = extractRequestMeta(req);

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.userBranchAssignment.findFirst({
          where: { id: assignmentId, restaurantId, branchId },
          include: { role: true, user: true },
        });
        if (!existing) {
          throw new NotFoundError('Branch user assignment not found');
        }

        let nextRoleId = existing.roleId;
        let nextRoleCode = existing.role.code;
        if (req.body.roleCode) {
          const role = await tx.role.findFirst({
            where: { restaurantId: null, code: req.body.roleCode },
          });
          if (!role) {
            throw new NotFoundError(`System role ${req.body.roleCode} not found`);
          }
          nextRoleId = role.id;
          nextRoleCode = role.code;
        }

        const nextIsOwner =
          req.body.isOwner !== undefined
            ? req.body.isOwner
            : nextRoleCode === 'BRANCH_OWNER'
            ? true
            : existing.isOwner;

        const next = await tx.userBranchAssignment.update({
          where: { id: assignmentId },
          data: {
            status: req.body.status,
            roleId: nextRoleId,
            isOwner: nextIsOwner,
          },
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                status: true,
              },
            },
            role: { select: { code: true, name: true } },
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'BRANCH_USER_ASSIGNMENT_UPDATED',
          entityType: 'user_branch_assignment',
          entityId: assignmentId,
          beforeJson: {
            status: existing.status,
            roleCode: existing.role.code,
            isOwner: existing.isOwner,
          },
          afterJson: {
            status: next.status,
            roleCode: next.role.code,
            isOwner: next.isOwner,
          },
          ...meta,
        });

        return next;
      });

      sendSuccess(res, 200, updated);
    })
  );

  // List Cross-Branch View Grants on branch
  router.get(
    '/:restaurantId/branches/:branchId/cross-branch-grants',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('grant.cross_branch:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');

      const grants = await prisma.crossBranchViewGrant.findMany({
        where: { restaurantId, targetBranchId: branchId },
        orderBy: { createdAt: 'desc' },
        include: {
          grantee: { select: { id: true, fullName: true, email: true } },
          grantedBy: { select: { id: true, fullName: true } },
        },
      });

      sendSuccess(res, 200, grants);
    })
  );

  // Explicit Cross-Branch View Grant (strictly view-only, non-financial)
  router.post(
    '/:restaurantId/branches/:branchId/cross-branch-grants',
    validateRequest({
      params: branchParamsSchema,
      body: createCrossBranchGrantSchema,
    }),
    authMiddleware.requireBranchPermission('grant.cross_branch:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const grant = await prisma.$transaction(async (tx) => {
        const grantee = await tx.user.findUnique({
          where: { id: req.body.granteeUserId },
        });
        if (!grantee) {
          throw new NotFoundError('Grantee user not found');
        }

        const created = await tx.crossBranchViewGrant.create({
          data: {
            restaurantId,
            targetBranchId: branchId,
            granteeUserId: req.body.granteeUserId,
            grantedByUserId: req.auth!.user.id,
            allowedModules: req.body.allowedModules,
            reason: req.body.reason,
            expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null,
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          action: 'CROSS_BRANCH_VIEW_GRANTED',
          entityType: 'cross_branch_view_grant',
          entityId: created.id,
          afterJson: {
            granteeUserId: created.granteeUserId,
            allowedModules: created.allowedModules,
          },
          ...meta,
        });

        return created;
      });

      sendSuccess(res, 201, grant);
    })
  );

  // List Explicit Financial Access Grants on branch
  router.get(
    '/:restaurantId/branches/:branchId/financial-grants',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('grant.financial:manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');

      const grants = await prisma.financialAccessGrant.findMany({
        where: { restaurantId, branchId },
        orderBy: { createdAt: 'desc' },
        include: {
          grantee: {
            select: {
              id: true,
              fullName: true,
              email: true,
              isSuperAdmin: true,
            },
          },
          grantedByOwner: { select: { id: true, fullName: true } },
        },
      });

      sendSuccess(res, 200, grants);
    })
  );

  // Explicit Branch Financial Access Grant (required for Super Admin / non-owner financial visibility)
  router.post(
    '/:restaurantId/branches/:branchId/financial-grants',
    validateRequest({
      params: branchParamsSchema,
      body: createFinancialGrantSchema,
    }),
    authMiddleware.requireBranchPermission('grant.financial:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      // Only a branch owner of this branch can issue FinancialAccessGrant
      const isBranchOwner = req.auth!.assignments.some(
        (a) =>
          a.restaurantId === restaurantId &&
          a.branchId === branchId &&
          a.isOwner
      );
      if (!isBranchOwner) {
        throw new AuthorizationError(
          'FORBIDDEN',
          'Only an owner of this branch can grant explicit financial access'
        );
      }

      const grant = await prisma.$transaction(async (tx) => {
        const grantee = await tx.user.findUnique({
          where: { id: req.body.granteeUserId },
        });
        if (!grantee) {
          throw new NotFoundError('Grantee user not found');
        }

        const created = await tx.financialAccessGrant.create({
          data: {
            restaurantId,
            branchId,
            granteeUserId: req.body.granteeUserId,
            grantedByOwnerId: req.auth!.user.id,
            accessLevel: req.body.accessLevel,
            reason: req.body.reason,
            expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null,
          },
        });

        await tx.notification.create({
          data: {
            restaurantId,
            branchId,
            userId: req.body.granteeUserId,
            type: 'FINANCIAL_ACCESS_GRANTED',
            title: 'Financial access granted',
            body: `You were granted ${req.body.accessLevel} branch financial access.`,
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          actorRoleCode: 'BRANCH_OWNER',
          action: 'FINANCIAL_ACCESS_GRANTED',
          entityType: 'financial_access_grant',
          entityId: created.id,
          afterJson: {
            granteeUserId: created.granteeUserId,
            accessLevel: created.accessLevel,
            expiresAt: created.expiresAt?.toISOString() ?? null,
          },
          ...meta,
        });

        return created;
      });

      sendSuccess(res, 201, grant);
    })
  );

  router.delete(
    '/:restaurantId/branches/:branchId/financial-grants/:grantId',
    validateRequest({ params: grantParamsSchema }),
    authMiddleware.requireBranchPermission('grant.financial:manage', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const grantId = getRouteParam(req, 'grantId');
      const meta = extractRequestMeta(req);

      const revoked = await prisma.$transaction(async (tx) => {
        const existing = await tx.financialAccessGrant.findFirst({
          where: { id: grantId, restaurantId, branchId, revokedAt: null },
        });
        if (!existing) {
          throw new NotFoundError('Active financial grant not found');
        }

        const updated = await tx.financialAccessGrant.update({
          where: { id: grantId },
          data: { revokedAt: new Date() },
        });

        await tx.notification.create({
          data: {
            restaurantId,
            branchId,
            userId: existing.granteeUserId,
            type: 'FINANCIAL_ACCESS_REVOKED',
            title: 'Financial access revoked',
            body: 'Your branch financial access grant was revoked.',
          },
        });

        await writeAuditLog(tx, {
          restaurantId,
          branchId,
          actorUserId: req.auth!.user.id,
          actorRoleCode: 'BRANCH_OWNER',
          action: 'FINANCIAL_ACCESS_REVOKED',
          entityType: 'financial_access_grant',
          entityId: grantId,
          ...meta,
        });

        return updated;
      });

      sendSuccess(res, 200, revoked);
    })
  );

  // Strictly single-branch Financial Foundation Endpoint: Daily Sales Closes
  router.get(
    '/:restaurantId/branches/:branchId/daily-sales-closes',
    validateRequest({
      params: branchParamsSchema,
      query: paginationQuerySchema,
    }),
    authMiddleware.requireBranchPermission('daily_sales:read_close', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const { page, limit } = req.query as unknown as {
        page: number;
        limit: number;
      };

      const [items, total] = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: true,
        },
        (tx) =>
          Promise.all([
            tx.dailySalesClose.findMany({
              where: { restaurantId, branchId },
              skip: (page - 1) * limit,
              take: limit,
              orderBy: { businessDate: 'desc' },
            }),
            tx.dailySalesClose.count({
              where: { restaurantId, branchId },
            }),
          ])
      );

      sendSuccess(res, 200, items, {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    })
  );

  router.post(
    '/:restaurantId/branches/:branchId/daily-sales-closes',
    validateRequest({
      params: branchParamsSchema,
      body: createDailySalesCloseSchema,
    }),
    authMiddleware.requireBranchPermission('daily_sales:read_close', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const meta = extractRequestMeta(req);

      const gross = new Prisma.Decimal(req.body.cashSalesTotal).plus(
        req.body.upiSalesTotal
      );
      const variance = new Prisma.Decimal(req.body.declaredCashAmount).minus(
        req.body.cashSalesTotal
      );

      const created = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: true,
        },
        async (tx) => {
          const entry = await tx.dailySalesClose.create({
            data: {
              restaurantId,
              branchId,
              businessDate: new Date(`${req.body.businessDate}T00:00:00.000Z`),
              cashSalesTotal: new Prisma.Decimal(req.body.cashSalesTotal),
              upiSalesTotal: new Prisma.Decimal(req.body.upiSalesTotal),
              grossSalesTotal: gross,
              orderCount: req.body.orderCount,
              declaredCashAmount: new Prisma.Decimal(req.body.declaredCashAmount),
              cashVarianceAmount: variance,
              status: 'CLOSED',
              notes: req.body.notes ?? null,
              closedByUserId: req.auth!.user.id,
              closedAt: new Date(),
            },
          });

          await writeAuditLog(tx, {
            restaurantId,
            branchId,
            actorUserId: req.auth!.user.id,
            action: 'DAILY_SALES_CLOSED',
            entityType: 'daily_sales_close',
            entityId: entry.id,
            afterJson: {
              businessDate: req.body.businessDate,
              grossSalesTotal: gross.toString(),
            },
            ...meta,
          });

          return entry;
        }
      );

      sendSuccess(res, 201, created);
    })
  );

  // Branch Audit Logs (redacts financial payloads if caller lacks branch financial access)
  router.get(
    '/:restaurantId/branches/:branchId/audit-logs',
    validateRequest({
      params: branchParamsSchema,
      query: paginationQuerySchema,
    }),
    authMiddleware.requireBranchPermission('audit_log:read', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const { page, limit } = req.query as unknown as {
        page: number;
        limit: number;
      };

      const hasBranchFinancialAccess =
        req.auth!.assignments.some(
          (a) =>
            a.restaurantId === restaurantId &&
            a.branchId === branchId &&
            a.permissions.has('daily_sales:read_close')
        ) ||
        req.auth!.financialGrants.some(
          (g) => g.restaurantId === restaurantId && g.branchId === branchId
        );

      const whereClause: Prisma.AuditLogWhereInput = {
        restaurantId,
        branchId,
        ...(!hasBranchFinancialAccess
          ? {
              entityType: {
                notIn: [
                  'daily_sales_close',
                  'expense',
                  'payroll_run',
                  'purchase_order',
                ],
              },
            }
          : {}),
      };

      const [logs, total] = await Promise.all([
        prisma.auditLog.findMany({
          where: whereClause,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        prisma.auditLog.count({ where: whereClause }),
      ]);

      sendSuccess(res, 200, logs, {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    })
  );

  // Branch Delivery Config (GET / PUT)
  router.get(
    '/:restaurantId/branches/:branchId/delivery-config',
    validateRequest({ params: branchParamsSchema }),
    authMiddleware.requireBranchPermission('branch.settings:delivery_upi'),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');

      const config = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: false,
        },
        async (tx) => {
          const branch = await tx.branch.findFirst({
            where: { id: branchId, restaurantId },
            include: { deliveryConfigs: true },
          });
          if (!branch) {
            throw new NotFoundError('Branch not found');
          }
          return branch.deliveryConfigs[0] ?? null;
        }
      );

      sendSuccess(res, 200, config);
    })
  );

  router.put(
    '/:restaurantId/branches/:branchId/delivery-config',
    validateRequest({
      params: branchParamsSchema,
      body: updateDeliveryConfigSchema,
    }),
    authMiddleware.requireBranchPermission('branch.settings:delivery_upi', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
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
          const branch = await tx.branch.findFirst({
            where: { id: branchId, restaurantId },
            include: { deliveryConfigs: true },
          });
          if (!branch) {
            throw new NotFoundError('Branch not found');
          }

          const existing = branch.deliveryConfigs[0] ?? null;
          const next = await tx.branchDeliveryConfig.upsert({
            where: { branchId },
            update: {
              isActive: req.body.isActive ?? existing?.isActive ?? true,
              perKmRate: req.body.perKmRate ?? existing?.perKmRate ?? 12,
              minimumFee: req.body.minimumFee ?? existing?.minimumFee ?? 40,
              maxRadiusKm: req.body.maxRadiusKm ?? existing?.maxRadiusKm ?? 50,
              roundingMode:
                req.body.roundingMode ?? existing?.roundingMode ?? 'ROUND_UP_KM',
            },
            create: {
              restaurantId,
              branchId,
              isActive: req.body.isActive ?? true,
              perKmRate: req.body.perKmRate ?? 12,
              minimumFee: req.body.minimumFee ?? 40,
              maxRadiusKm: req.body.maxRadiusKm ?? 50,
              roundingMode: req.body.roundingMode ?? 'ROUND_UP_KM',
            },
          });

          await writeAuditLog(tx, {
            restaurantId,
            branchId,
            actorUserId: req.auth!.user.id,
            action: 'BRANCH_DELIVERY_CONFIG_UPDATED',
            entityType: 'branch_delivery_config',
            entityId: next.id,
            beforeJson: existing
              ? {
                  isActive: existing.isActive,
                  perKmRate: Number(existing.perKmRate),
                  minimumFee: Number(existing.minimumFee),
                  maxRadiusKm: Number(existing.maxRadiusKm),
                  roundingMode: existing.roundingMode,
                }
              : undefined,
            afterJson: {
              isActive: next.isActive,
              perKmRate: Number(next.perKmRate),
              minimumFee: Number(next.minimumFee),
              maxRadiusKm: Number(next.maxRadiusKm),
              roundingMode: next.roundingMode,
            },
            ...meta,
          });

          return next;
        }
      );

      sendSuccess(res, 200, updated);
    })
  );

  // Branch Menu Item Override (availability / branch-specific price)
  router.put(
    '/:restaurantId/branches/:branchId/menu-items/:menuItemId',
    validateRequest({
      params: branchParamsSchema.extend({ menuItemId: uuidSchema }),
      body: upsertBranchMenuOverrideSchema,
    }),
    authMiddleware.requireBranchPermission('branch.settings:delivery_upi', {
      writeMode: 'READ_WRITE',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const menuItemId = getRouteParam(req, 'menuItemId');
      const meta = extractRequestMeta(req);

      const saved = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: false,
        },
        async (tx) => {
          const [branch, menuItem] = await Promise.all([
            tx.branch.findFirst({ where: { id: branchId, restaurantId } }),
            tx.menuItem.findFirst({
              where: { id: menuItemId, restaurantId, OR: [{ branchId: null }, { branchId }] },
            }),
          ]);
          if (!branch) throw new NotFoundError('Branch not found');
          if (!menuItem) throw new NotFoundError('Menu item not found');

          const next = await tx.branchMenuItem.upsert({
            where: {
              branchId_menuItemId: {
                branchId,
                menuItemId,
              },
            },
            update: {
              isAvailable: req.body.isAvailable ?? undefined,
              priceOverride:
                req.body.priceOverride !== undefined
                  ? req.body.priceOverride
                  : undefined,
            },
            create: {
              restaurantId,
              branchId,
              menuItemId,
              isAvailable: req.body.isAvailable ?? true,
              priceOverride: req.body.priceOverride ?? null,
            },
          });

          await writeAuditLog(tx, {
            restaurantId,
            branchId,
            actorUserId: req.auth!.user.id,
            action: 'BRANCH_MENU_ITEM_OVERRIDE_UPDATED',
            entityType: 'branch_menu_item',
            entityId: next.id,
            afterJson: {
              menuItemId: next.menuItemId,
              isAvailable: next.isAvailable,
              priceOverride:
                next.priceOverride !== null ? Number(next.priceOverride) : null,
            },
            ...meta,
          });

          return next;
        }
      );

      sendSuccess(res, 200, saved);
    })
  );

  return router;
}
