import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { asyncHandler, sendSuccess } from '../../common/http.js';
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';

export function createRbacRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();

  router.use(authMiddleware.requireAuth);

  router.get(
    '/roles',
    asyncHandler(async (_req, res) => {
      const roles = await prisma.role.findMany({
        where: { restaurantId: null },
        orderBy: { code: 'asc' },
        include: {
          permissions: {
            include: { permission: true },
            orderBy: { permission: { code: 'asc' } },
          },
        },
      });

      const payload = roles.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        scopeLevel: r.scopeLevel,
        isSystem: r.isSystem,
        description: r.description,
        permissions: r.permissions.map((rp) => ({
          id: rp.permission.id,
          code: rp.permission.code,
          module: rp.permission.module,
          action: rp.permission.action,
          isFinancial: rp.permission.isFinancial,
          description: rp.permission.description,
        })),
      }));

      sendSuccess(res, 200, payload);
    })
  );

  router.get(
    '/permissions',
    asyncHandler(async (_req, res) => {
      const permissions = await prisma.permission.findMany({
        orderBy: [{ module: 'asc' }, { code: 'asc' }],
      });
      sendSuccess(res, 200, permissions);
    })
  );

  return router;
}
