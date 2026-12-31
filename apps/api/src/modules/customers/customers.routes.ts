import { Router } from 'express';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { BranchCustomerList } from '@restora/shared-types';
import { customerListQuerySchema, uuidSchema } from '@restora/shared-validation';
import { AuthorizationError } from '../../common/errors.js';
import { asyncHandler, getRouteParam, sendSuccess } from '../../common/http.js';
import { withTenantScope } from '../../db/prisma.js';
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';
import { validateRequest } from '../../middleware/validate.js';

const branchParamsSchema = z.object({
  restaurantId: uuidSchema,
  branchId: uuidSchema,
});

export function createCustomersRouter(
  prisma: PrismaClient,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();
  router.use(authMiddleware.requireAuth);

  // Customers of exactly one branch. Order values are left out: this is not a financial view.
  router.get(
    '/:restaurantId/branches/:branchId/customers',
    validateRequest({ params: branchParamsSchema, query: customerListQuerySchema }),
    authMiddleware.requireBranchPermission('customer:read_manage', {
      writeMode: 'READ_ONLY',
    }),
    asyncHandler(async (req, res) => {
      const restaurantId = getRouteParam(req, 'restaurantId');
      const branchId = getRouteParam(req, 'branchId');
      const { page, limit, search } = req.query as unknown as z.infer<
        typeof customerListQuerySchema
      >;

      // Riders hold customer:read_manage for contact details on their deliveries,
      // which they already see on each order; they do not get the full directory.
      if (req.auth!.branchAccess?.grantedVia === 'BRANCH_ROLE') {
        const hasDirectoryRole = req.auth!.assignments.some(
          (a) =>
            a.restaurantId === restaurantId &&
            (a.branchId === branchId || a.branchId === null) &&
            a.roleCode !== 'DELIVERY_RIDER' &&
            a.permissions.has('customer:read_manage')
        );
        if (!hasDirectoryRole) {
          throw new AuthorizationError(
            'FORBIDDEN',
            'Delivery riders cannot view the branch customer list'
          );
        }
      }

      const where: Prisma.CustomerWhereInput = {
        restaurantId,
        branchId,
        ...(search
          ? {
              OR: [
                { fullName: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search } },
              ],
            }
          : {}),
      };

      const [customers, total] = await withTenantScope(
        prisma,
        {
          userId: req.auth!.user.id,
          restaurantId,
          branchId,
          hasFinancialAccess: false,
        },
        async (tx) => [
          await tx.customer.findMany({
            where,
            skip: (page - 1) * limit,
            take: limit,
            orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
            include: {
              addresses: {
                orderBy: { createdAt: 'desc' },
                select: { id: true, addressLine: true, landmark: true },
              },
              orders: {
                orderBy: { createdAt: 'desc' },
                take: 1,
                select: { createdAt: true },
              },
              _count: { select: { orders: true } },
            },
          }),
          await tx.customer.count({ where }),
        ] as const
      );

      const payload: BranchCustomerList = {
        items: customers.map((c) => {
          // Checkout stores the address again on every order; show each one once.
          const unique = new Map(
            c.addresses.map((a) => [`${a.addressLine}|${a.landmark ?? ''}`, a])
          );
          return {
            id: c.id,
            fullName: c.fullName,
            phone: c.phone,
            ordersCount: c._count.orders,
            lastOrderAt: c.orders[0]?.createdAt.toISOString() ?? null,
            createdAt: c.createdAt.toISOString(),
            addresses: Array.from(unique.values()),
          };
        }),
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      };

      sendSuccess(res, 200, payload);
    })
  );

  return router;
}
