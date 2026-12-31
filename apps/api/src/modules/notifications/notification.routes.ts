import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema, uuidSchema } from '@restora/shared-validation';
import { NotFoundError } from '../../common/errors.js';
import { asyncHandler, getRouteParam, sendSuccess } from '../../common/http.js';
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';
import { validateRequest } from '../../middleware/validate.js';

const notificationParamsSchema = z.object({
  notificationId: uuidSchema,
});

export function createNotificationRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();

  router.use(authMiddleware.requireAuth);

  router.get(
    '/',
    validateRequest({ query: paginationQuerySchema }),
    asyncHandler(async (req, res) => {
      const userId = req.auth!.user.id;
      const { page, limit } = req.query as unknown as {
        page: number;
        limit: number;
      };
      const skip = (page - 1) * limit;

      const [items, total, unreadCount] = await Promise.all([
        prisma.notification.findMany({
          where: { userId },
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        prisma.notification.count({ where: { userId } }),
        prisma.notification.count({ where: { userId, isRead: false } }),
      ]);

      sendSuccess(
        res,
        200,
        {
          items,
          unreadCount,
        },
        {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        }
      );
    })
  );

  router.patch(
    '/:notificationId/read',
    validateRequest({ params: notificationParamsSchema }),
    asyncHandler(async (req, res) => {
      const userId = req.auth!.user.id;
      const notificationId = getRouteParam(req, 'notificationId');

      const existing = await prisma.notification.findFirst({
        where: { id: notificationId, userId },
      });
      if (!existing) {
        throw new NotFoundError('Notification not found');
      }

      const updated = await prisma.notification.update({
        where: { id: notificationId },
        data: {
          isRead: true,
          readAt: existing.readAt ?? new Date(),
        },
      });

      sendSuccess(res, 200, updated);
    })
  );

  router.post(
    '/read-all',
    asyncHandler(async (req, res) => {
      const userId = req.auth!.user.id;
      const result = await prisma.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true, readAt: new Date() },
      });

      sendSuccess(res, 200, { markedReadCount: result.count });
    })
  );

  return router;
}
