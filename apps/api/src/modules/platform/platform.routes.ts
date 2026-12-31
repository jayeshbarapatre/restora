import { Router } from 'express';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  createRestaurantSchema,
  paginationQuerySchema,
  updateRestaurantConfigSchema,
  uuidSchema,
} from '@restora/shared-validation';
import {
  asyncHandler,
  extractRequestMeta,
  getRouteParam,
  sendSuccess,
} from '../../common/http.js';
import { AuthorizationError, NotFoundError } from '../../common/errors.js';
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';
import { validateRequest } from '../../middleware/validate.js';
import { writeAuditLog } from '../audit-logs/audit.service.js';

const restaurantParamsSchema = z.object({
  restaurantId: uuidSchema,
});

const updateRestaurantStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'ARCHIVED']),
});

const recordBackupJobSchema = z.object({
  scope: z.enum(['PLATFORM', 'RESTAURANT', 'BRANCH']).default('PLATFORM'),
  filePath: z.string().trim().min(3).max(500).optional(),
  checksumSha256: z.string().trim().length(64).optional(),
  notes: z.string().trim().max(500).optional(),
});

const listFilterQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(120).optional(),
  status: z.string().trim().max(40).optional(),
  action: z.string().trim().max(120).optional(),
  restaurantId: uuidSchema.optional(),
});

export function createPlatformRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();

  router.use(authMiddleware.requireAuth, authMiddleware.requireSuperAdmin);

  // Super Admin Operational Dashboard (strictly non-financial metadata only)
  router.get(
    '/dashboard',
    asyncHandler(async (_req, res) => {
      const now = new Date();
      const sevenDaysAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
      sevenDaysAgo.setUTCHours(0, 0, 0, 0);

      const [
        restaurants,
        branches,
        usersTotal,
        ownersTotal,
        activeFinancialGrantsCount,
        recentAudits,
        activityLogs,
      ] = await Promise.all([
        prisma.restaurant.findMany({
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            code: true,
            status: true,
            _count: { select: { branches: true } },
            branches: {
              select: { status: true },
            },
          },
        }),
        prisma.branch.findMany({
          select: { status: true },
        }),
        prisma.user.count(),
        prisma.userBranchAssignment.count({
          where: { isOwner: true, status: 'ACTIVE' },
        }),
        prisma.financialAccessGrant.count({
          where: {
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
        }),
        prisma.auditLog.findMany({
          where: {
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
          select: {
            id: true,
            action: true,
            entityType: true,
            restaurantId: true,
            branchId: true,
            actorUserId: true,
            createdAt: true,
          },
        }),
        prisma.auditLog.findMany({
          where: {
            createdAt: { gte: sevenDaysAgo },
            entityType: {
              notIn: [
                'daily_sales_close',
                'expense',
                'payroll_run',
                'purchase_order',
              ],
            },
          },
          select: { createdAt: true },
        }),
      ]);

      const dayCounts = new Map<string, number>();
      for (let i = 0; i < 7; i++) {
        const d = new Date(sevenDaysAgo.getTime() + i * 24 * 60 * 60 * 1000);
        dayCounts.set(d.toISOString().slice(0, 10), 0);
      }
      for (const row of activityLogs) {
        const key = row.createdAt.toISOString().slice(0, 10);
        if (dayCounts.has(key)) {
          dayCounts.set(key, (dayCounts.get(key) ?? 0) + 1);
        }
      }

      sendSuccess(res, 200, {
        totals: {
          restaurantsTotal: restaurants.length,
          restaurantsActive: restaurants.filter((r) => r.status === 'ACTIVE').length,
          restaurantsSuspended: restaurants.filter((r) => r.status === 'SUSPENDED')
            .length,
          branchesTotal: branches.length,
          branchesActive: branches.filter((b) => b.status === 'ACTIVE').length,
          branchesInactive: branches.filter((b) => b.status === 'INACTIVE').length,
          branchesArchived: branches.filter((b) => b.status === 'ARCHIVED').length,
          usersTotal,
          ownersTotal,
          activeFinancialGrantsCount,
        },
        branchesPerRestaurant: restaurants.slice(0, 8).map((r) => ({
          restaurantId: r.id,
          restaurantName: r.name,
          restaurantCode: r.code,
          status: r.status,
          totalBranches: r._count.branches,
          activeBranches: r.branches.filter((b) => b.status === 'ACTIVE').length,
        })),
        dailyActivitySeries: Array.from(dayCounts.entries()).map(
          ([date, eventsCount]) => ({ date, eventsCount })
        ),
        recentAuditLogs: recentAudits,
      });
    })
  );

  router.get(
    '/restaurants',
    validateRequest({ query: listFilterQuerySchema }),
    asyncHandler(async (req, res) => {
      const { page, limit, search, status } = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        status?: string;
      };
      const skip = (page - 1) * limit;

      const where: Prisma.RestaurantWhereInput = {
        ...(status && ['ACTIVE', 'SUSPENDED', 'ARCHIVED'].includes(status)
          ? { status: status as 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED' }
          : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { slug: { contains: search, mode: 'insensitive' } },
                { code: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };

      const [items, total] = await Promise.all([
        prisma.restaurant.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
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
            _count: { select: { branches: true } },
          },
        }),
        prisma.restaurant.count({ where }),
      ]);

      sendSuccess(res, 200, items, {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    })
  );

  router.post(
    '/restaurants',
    validateRequest({ body: createRestaurantSchema }),
    asyncHandler(async (req, res) => {
      const meta = extractRequestMeta(req);
      const created = await prisma.$transaction(async (tx) => {
        const restaurant = await tx.restaurant.create({
          data: {
            name: req.body.name,
            slug: req.body.slug,
            code: req.body.code,
            timezone: req.body.timezone,
            currency: req.body.currency,
            createdById: req.auth!.user.id,
          },
        });

        await writeAuditLog(tx, {
          restaurantId: restaurant.id,
          actorUserId: req.auth!.user.id,
          actorRoleCode: 'SUPER_ADMIN',
          action: 'PLATFORM_RESTAURANT_CREATED',
          entityType: 'restaurant',
          entityId: restaurant.id,
          afterJson: restaurant,
          ...meta,
        });

        return restaurant;
      });

      sendSuccess(res, 201, created);
    })
  );

  router.patch(
    '/restaurants/:restaurantId',
    validateRequest({
      params: restaurantParamsSchema,
      body: updateRestaurantConfigSchema,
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
          actorRoleCode: 'SUPER_ADMIN',
          action: 'PLATFORM_RESTAURANT_CONFIG_UPDATED',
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

  router.patch(
    '/restaurants/:restaurantId/status',
    validateRequest({
      params: restaurantParamsSchema,
      body: updateRestaurantStatusSchema,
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

        const next = await tx.restaurant.update({
          where: { id: restaurantId },
          data: { status: req.body.status },
        });

        await writeAuditLog(tx, {
          restaurantId,
          actorUserId: req.auth!.user.id,
          actorRoleCode: 'SUPER_ADMIN',
          action: 'PLATFORM_RESTAURANT_STATUS_UPDATED',
          entityType: 'restaurant',
          entityId: restaurantId,
          beforeJson: { status: existing.status },
          afterJson: { status: next.status },
          ...meta,
        });

        return next;
      });

      sendSuccess(res, 200, updated);
    })
  );

  router.get(
    '/owners',
    validateRequest({ query: listFilterQuerySchema }),
    asyncHandler(async (req, res) => {
      const { page, limit, search, restaurantId } = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        restaurantId?: string;
      };
      const skip = (page - 1) * limit;

      const where: Prisma.UserBranchAssignmentWhereInput = {
        isOwner: true,
        ...(restaurantId ? { restaurantId } : {}),
        ...(search
          ? {
              user: {
                OR: [
                  { fullName: { contains: search, mode: 'insensitive' } },
                  { email: { contains: search, mode: 'insensitive' } },
                  { phone: { contains: search, mode: 'insensitive' } },
                ],
              },
            }
          : {}),
      };

      const [assignments, total] = await Promise.all([
        prisma.userBranchAssignment.findMany({
          where,
          skip,
          take: limit,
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
            restaurant: {
              select: { id: true, name: true, code: true },
            },
            branch: {
              select: { id: true, name: true, code: true, status: true },
            },
            role: { select: { code: true, name: true } },
          },
        }),
        prisma.userBranchAssignment.count({ where }),
      ]);

      sendSuccess(res, 200, assignments, {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    })
  );

  router.get(
    '/users/lookup',
    asyncHandler(async (req, res) => {
      const q =
        typeof req.query.q === 'string' ? req.query.q.trim() : '';

      const users = await prisma.user.findMany({
        where: q
          ? {
              OR: [
                { fullName: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q, mode: 'insensitive' } },
              ],
            }
          : undefined,
        take: 20,
        orderBy: { fullName: 'asc' },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          isSuperAdmin: true,
          status: true,
        },
      });

      sendSuccess(res, 200, users);
    })
  );

  router.get(
    '/audit-logs',
    validateRequest({ query: listFilterQuerySchema }),
    asyncHandler(async (req, res) => {
      const { page, limit, search, action, restaurantId } =
        req.query as unknown as {
          page: number;
          limit: number;
          search?: string;
          action?: string;
          restaurantId?: string;
        };
      const skip = (page - 1) * limit;

      const where: Prisma.AuditLogWhereInput = {
        entityType: {
          notIn: [
            'daily_sales_close',
            'expense',
            'payroll_run',
            'purchase_order',
          ],
        },
        ...(restaurantId ? { restaurantId } : {}),
        ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
        ...(search
          ? {
              OR: [
                { action: { contains: search, mode: 'insensitive' } },
                { entityType: { contains: search, mode: 'insensitive' } },
                { entityId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };

      const [logs, total] = await Promise.all([
        prisma.auditLog.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        prisma.auditLog.count({ where }),
      ]);

      sendSuccess(res, 200, logs, {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    })
  );

  router.get(
    '/backups',
    validateRequest({ query: paginationQuerySchema }),
    asyncHandler(async (req, res) => {
      const { page, limit } = req.query as unknown as {
        page: number;
        limit: number;
      };
      const [jobs, total] = await Promise.all([
        prisma.backupJob.findMany({
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        prisma.backupJob.count(),
      ]);

      sendSuccess(
        res,
        200,
        jobs.map((j) => ({
          ...j,
          sizeBytes: j.sizeBytes ? j.sizeBytes.toString() : null,
        })),
        {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        }
      );
    })
  );

  router.post(
    '/backups',
    validateRequest({ body: recordBackupJobSchema }),
    asyncHandler(async (req, res) => {
      if (req.body.scope !== 'PLATFORM') {
        throw new AuthorizationError(
          'FORBIDDEN',
          'Super Admin backup endpoint manages platform scope backups only'
        );
      }

      const meta = extractRequestMeta(req);
      const job = await prisma.$transaction(async (tx) => {
        const created = await tx.backupJob.create({
          data: {
            scope: 'PLATFORM',
            initiatedByUserId: req.auth!.user.id,
            status: 'QUEUED',
            filePath: req.body.filePath ?? null,
            checksumSha256: req.body.checksumSha256 ?? null,
            notes: req.body.notes ?? 'Queued via Super Admin API',
          },
        });

        await writeAuditLog(tx, {
          actorUserId: req.auth!.user.id,
          actorRoleCode: 'SUPER_ADMIN',
          action: 'PLATFORM_BACKUP_QUEUED',
          entityType: 'backup_job',
          entityId: created.id,
          afterJson: { scope: created.scope, status: created.status },
          ...meta,
        });

        return created;
      });

      sendSuccess(res, 201, {
        ...job,
        sizeBytes: job.sizeBytes ? job.sizeBytes.toString() : null,
      });
    })
  );

  return router;
}
