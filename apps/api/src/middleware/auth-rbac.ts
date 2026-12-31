import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import {
  PERMISSION_DEFINITIONS,
  type FinancialAccessLevel,
  type PermissionCode,
  type RoleCode,
} from '@restora/shared-types';
import { AuthenticationError, AuthorizationError } from '../common/errors.js';
import { extractRequestMeta, getRouteParam } from '../common/http.js';
import { writeAuditLog } from '../modules/audit-logs/audit.service.js';
import type { TokenService } from '../modules/auth/token.service.js';

export interface ResolvedAssignment {
  id: string;
  restaurantId: string;
  branchId: string | null;
  roleCode: RoleCode;
  isOwner: boolean;
  permissions: Set<PermissionCode>;
}

export interface ResolvedCrossBranchGrant {
  id: string;
  restaurantId: string;
  targetBranchId: string;
  allowedModules: Set<string>;
}

export interface ResolvedFinancialGrant {
  id: string;
  restaurantId: string;
  branchId: string;
  accessLevel: FinancialAccessLevel;
}

export interface AuthContext {
  user: {
    id: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    isSuperAdmin: boolean;
  };
  sessionId: string;
  assignments: ResolvedAssignment[];
  crossBranchGrants: ResolvedCrossBranchGrant[];
  financialGrants: ResolvedFinancialGrant[];
  branchAccess?: {
    restaurantId: string;
    branchId: string;
    hasFinancialAccess: boolean;
    grantedVia: 'BRANCH_ROLE' | 'FINANCIAL_GRANT' | 'CROSS_BRANCH_VIEW' | 'SUPER_ADMIN_SETUP';
  };
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const PERMISSION_META_MAP = new Map<
  PermissionCode,
  (typeof PERMISSION_DEFINITIONS)[number]
>(PERMISSION_DEFINITIONS.map((p) => [p.code, p]));

const SUPER_ADMIN_NON_FINANCIAL_PERMS = new Set<PermissionCode>([
  'platform.restaurant:manage',
  'restaurant.profile:manage',
  'branch:create_manage',
  'branch.settings:delivery_upi',
  'user.branch:manage',
  'notification:read',
  'audit_log:read',
  'backup.platform:manage',
]);

export class AuthMiddleware {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly tokens: TokenService
  ) {}

  private async resolveAuthFromToken(token: string): Promise<AuthContext> {
    const claims = await this.tokens.verifyAccessToken(token);
    const now = new Date();

    const session = await this.prisma.refreshSession.findUnique({
      where: { id: claims.sid },
      include: {
        user: {
          include: {
            branchAssignments: {
              where: { status: 'ACTIVE' },
              include: {
                role: {
                  include: {
                    permissions: {
                      include: { permission: true },
                    },
                  },
                },
              },
            },
            receivedCrossBranchGrants: {
              where: {
                revokedAt: null,
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
              },
            },
            receivedFinancialGrants: {
              where: {
                revokedAt: null,
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
              },
            },
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt <= now ||
      session.userId !== claims.sub ||
      session.user.status !== 'ACTIVE' ||
      session.user.tokenVersion !== claims.tv
    ) {
      throw new AuthenticationError(
        'UNAUTHORIZED',
        'Session is no longer valid'
      );
    }

    return {
      user: {
        id: session.user.id,
        fullName: session.user.fullName,
        email: session.user.email,
        phone: session.user.phone,
        isSuperAdmin: session.user.isSuperAdmin,
      },
      sessionId: session.id,
      assignments: session.user.branchAssignments.map((a) => ({
        id: a.id,
        restaurantId: a.restaurantId,
        branchId: a.branchId,
        roleCode: a.role.code as RoleCode,
        isOwner: a.isOwner,
        permissions: new Set(
          a.role.permissions.map((rp) => rp.permission.code as PermissionCode)
        ),
      })),
      crossBranchGrants: session.user.receivedCrossBranchGrants.map((g) => ({
        id: g.id,
        restaurantId: g.restaurantId,
        targetBranchId: g.targetBranchId,
        allowedModules: new Set(g.allowedModules),
      })),
      financialGrants: session.user.receivedFinancialGrants.map((g) => ({
        id: g.id,
        restaurantId: g.restaurantId,
        branchId: g.branchId,
        accessLevel: g.accessLevel as FinancialAccessLevel,
      })),
    };
  }

  public requireAuth: RequestHandler = async (req, _res, next) => {
    try {
      const authHeader = req.header('Authorization');
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new AuthenticationError(
          'UNAUTHORIZED',
          'Missing Bearer authorization header'
        );
      }
      const token = authHeader.slice('Bearer '.length).trim();
      req.auth = await this.resolveAuthFromToken(token);
      next();
    } catch (error) {
      next(error);
    }
  };

  public optionalAuth: RequestHandler = async (req, _res, next) => {
    try {
      const authHeader = req.header('Authorization');
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice('Bearer '.length).trim();
        req.auth = await this.resolveAuthFromToken(token);
      }
      next();
    } catch {
      next();
    }
  };

  public requireSuperAdmin: RequestHandler = async (req, _res, next) => {
    if (!req.auth) {
      next(new AuthenticationError('UNAUTHORIZED'));
      return;
    }
    if (!req.auth.user.isSuperAdmin) {
      await this.recordSecurityDenial(req, 'SUPER_ADMIN_REQUIRED', null, null);
      next(
        new AuthorizationError(
          'FORBIDDEN',
          'Platform Super Admin privileges are required'
        )
      );
      return;
    }
    next();
  };

  public requireRestaurantScope(options?: {
    allowSuperAdminNonFinancial?: boolean;
    requiredPermission?: PermissionCode;
  }): RequestHandler {
    return async (req: Request, _res: Response, next: NextFunction) => {
      try {
        if (!req.auth) {
          throw new AuthenticationError('UNAUTHORIZED');
        }

        const restaurantId = req.params.restaurantId;
        if (typeof restaurantId !== 'string' || restaurantId.length === 0) {
          throw new AuthorizationError('FORBIDDEN', 'Restaurant scope missing');
        }

        // Prevent IDOR via body tampering
        if (
          req.body &&
          typeof req.body === 'object' &&
          'restaurantId' in req.body &&
          req.body.restaurantId &&
          req.body.restaurantId !== restaurantId
        ) {
          await this.recordSecurityDenial(
            req,
            'RESTAURANT_ID_TAMPERING',
            restaurantId,
            null
          );
          throw new AuthorizationError(
            'FORBIDDEN',
            'Body restaurantId does not match route tenant scope'
          );
        }

        if (
          options?.allowSuperAdminNonFinancial &&
          req.auth.user.isSuperAdmin
        ) {
          next();
          return;
        }

        const matchingAssignments = req.auth.assignments.filter(
          (a) => a.restaurantId === restaurantId
        );
        const hasAnyGrant =
          req.auth.crossBranchGrants.some(
            (g) => g.restaurantId === restaurantId
          ) ||
          req.auth.financialGrants.some((g) => g.restaurantId === restaurantId);

        if (matchingAssignments.length === 0 && !hasAnyGrant) {
          await this.recordSecurityDenial(
            req,
            'CROSS_TENANT_ACCESS_DENIED',
            restaurantId,
            null
          );
          throw new AuthorizationError(
            'FORBIDDEN',
            'Access denied outside your assigned restaurant'
          );
        }

        if (options?.requiredPermission) {
          const permMeta = PERMISSION_META_MAP.get(options.requiredPermission);
          if (permMeta?.isFinancial) {
            throw new AuthorizationError(
              'CONSOLIDATED_FINANCIALS_PROHIBITED',
              'Financial operations require an explicit single branch scope'
            );
          }

          const hasPerm = matchingAssignments.some((a) =>
            a.permissions.has(options.requiredPermission!)
          );
          if (!hasPerm) {
            await this.recordSecurityDenial(
              req,
              `MISSING_PERMISSION_${options.requiredPermission}`,
              restaurantId,
              null
            );
            throw new AuthorizationError(
              'FORBIDDEN',
              'Insufficient restaurant permissions'
            );
          }
        }

        next();
      } catch (error) {
        next(error);
      }
    };
  }

  public requireBranchPermission(
    permissionCode: PermissionCode,
    options?: { writeMode?: 'READ_ONLY' | 'READ_WRITE' }
  ): RequestHandler {
    return async (req: Request, _res: Response, next: NextFunction) => {
      try {
        if (!req.auth) {
          throw new AuthenticationError('UNAUTHORIZED');
        }

        const rawRestaurantId = req.params.restaurantId;
        const rawBranchId = req.params.branchId;
        if (
          typeof rawRestaurantId !== 'string' ||
          typeof rawBranchId !== 'string' ||
          rawRestaurantId.length === 0 ||
          rawBranchId.length === 0
        ) {
          throw new AuthorizationError(
            'FORBIDDEN',
            'Explicit restaurantId and branchId scope required'
          );
        }
        const restaurantId = rawRestaurantId;
        const branchId = rawBranchId;

        // Prevent IDOR via body tampering
        if (req.body && typeof req.body === 'object') {
          if (
            'restaurantId' in req.body &&
            req.body.restaurantId &&
            req.body.restaurantId !== restaurantId
          ) {
            await this.recordSecurityDenial(
              req,
              'BODY_RESTAURANT_MISMATCH',
              restaurantId,
              branchId
            );
            throw new AuthorizationError(
              'FORBIDDEN',
              'Request body restaurantId violates tenant scope'
            );
          }
          if (
            'branchId' in req.body &&
            req.body.branchId &&
            req.body.branchId !== branchId
          ) {
            await this.recordSecurityDenial(
              req,
              'BODY_BRANCH_MISMATCH',
              restaurantId,
              branchId
            );
            throw new AuthorizationError(
              'FORBIDDEN',
              'Request body branchId violates branch scope'
            );
          }
        }

        // Verify branch actually belongs to the restaurant (prevents cross-tenant branch probing)
        const branch = await this.prisma.branch.findFirst({
          where: { id: branchId, restaurantId },
          select: { id: true },
        });
        if (!branch) {
          await this.recordSecurityDenial(
            req,
            'INVALID_TENANT_BRANCH_PAIR',
            restaurantId,
            branchId
          );
          throw new AuthorizationError(
            'FORBIDDEN',
            'Branch access denied for the specified restaurant'
          );
        }

        const permMeta = PERMISSION_META_MAP.get(permissionCode);
        if (!permMeta) {
          throw new Error(`Unknown permission code: ${permissionCode}`);
        }

        const writeMode =
          options?.writeMode ??
          (req.method === 'GET' || req.method === 'HEAD'
            ? 'READ_ONLY'
            : 'READ_WRITE');

        // 1. Check direct branch role assignment (or restaurant-wide non-financial assignment)
        const directAssignment = req.auth.assignments.find(
          (a) =>
            a.restaurantId === restaurantId &&
            (a.branchId === branchId ||
              (a.branchId === null && !permMeta.isFinancial)) &&
            a.permissions.has(permissionCode)
        );

        if (permMeta.isFinancial) {
          if (directAssignment && directAssignment.branchId === branchId) {
            req.auth.branchAccess = {
              restaurantId,
              branchId,
              hasFinancialAccess: true,
              grantedVia: 'BRANCH_ROLE',
            };
            next();
            return;
          }

          // Check explicit FinancialAccessGrant (required for Super Admin & external viewers)
          const finGrant = req.auth.financialGrants.find(
            (g) =>
              g.restaurantId === restaurantId &&
              g.branchId === branchId &&
              (writeMode === 'READ_ONLY' || g.accessLevel === 'READ_WRITE')
          );

          if (finGrant) {
            req.auth.branchAccess = {
              restaurantId,
              branchId,
              hasFinancialAccess: true,
              grantedVia: 'FINANCIAL_GRANT',
            };
            await writeAuditLog(this.prisma, {
              restaurantId,
              branchId,
              actorUserId: req.auth.user.id,
              actorRoleCode: req.auth.user.isSuperAdmin ? 'SUPER_ADMIN' : null,
              action: 'FINANCIAL_GRANT_ACCESSED',
              entityType: 'financial_access_grant',
              entityId: finGrant.id,
              afterJson: { permissionCode, writeMode },
              ...extractRequestMeta(req),
            });
            next();
            return;
          }

          await this.recordSecurityDenial(
            req,
            req.auth.user.isSuperAdmin
              ? 'SUPER_ADMIN_FINANCIAL_BLOCKED'
              : 'BRANCH_FINANCIAL_ACCESS_DENIED',
            restaurantId,
            branchId
          );

          throw new AuthorizationError(
            req.auth.user.isSuperAdmin
              ? 'FINANCIAL_ACCESS_GRANT_REQUIRED'
              : 'FORBIDDEN',
            req.auth.user.isSuperAdmin
              ? 'Super Admin cannot access branch financial records without an explicit FinancialAccessGrant'
              : 'Financial records are strictly restricted to authorized personnel of this branch'
          );
        }

        // Non-financial permission evaluation
        if (directAssignment) {
          req.auth.branchAccess = {
            restaurantId,
            branchId,
            hasFinancialAccess: false,
            grantedVia: 'BRANCH_ROLE',
          };
          next();
          return;
        }

        // Cross-branch view grant (strictly read-only & non-financial)
        const crossGrant = req.auth.crossBranchGrants.find(
          (g) =>
            g.restaurantId === restaurantId &&
            g.targetBranchId === branchId &&
            g.allowedModules.has(permMeta.module)
        );
        if (crossGrant) {
          if (writeMode === 'READ_ONLY') {
            req.auth.branchAccess = {
              restaurantId,
              branchId,
              hasFinancialAccess: false,
              grantedVia: 'CROSS_BRANCH_VIEW',
            };
            next();
            return;
          }
          await this.recordSecurityDenial(
            req,
            'CROSS_BRANCH_WRITE_FORBIDDEN',
            restaurantId,
            branchId
          );
          throw new AuthorizationError(
            'CROSS_BRANCH_WRITE_FORBIDDEN',
            'Cross-branch access is strictly view-only'
          );
        }

        // Super Admin non-financial setup operations
        if (
          req.auth.user.isSuperAdmin &&
          SUPER_ADMIN_NON_FINANCIAL_PERMS.has(permissionCode)
        ) {
          req.auth.branchAccess = {
            restaurantId,
            branchId,
            hasFinancialAccess: false,
            grantedVia: 'SUPER_ADMIN_SETUP',
          };
          next();
          return;
        }

        await this.recordSecurityDenial(
          req,
          `BRANCH_PERMISSION_DENIED_${permissionCode}`,
          restaurantId,
          branchId
        );
        throw new AuthorizationError(
          'FORBIDDEN',
          'You lack permission for this branch resource'
        );
      } catch (error) {
        next(error);
      }
    };
  }

  public rejectConsolidatedFinancials: RequestHandler = async (
    req,
    _res,
    next
  ) => {
    const restaurantId =
      typeof req.params.restaurantId === 'string'
        ? req.params.restaurantId
        : null;
    await this.recordSecurityDenial(
      req,
      'CONSOLIDATED_FINANCIALS_PROHIBITED',
      restaurantId,
      null
    );
    next(
      new AuthorizationError(
        'CONSOLIDATED_FINANCIALS_PROHIBITED',
        'Consolidated multi-branch financial reports are strictly prohibited'
      )
    );
  };

  private async recordSecurityDenial(
    req: Request,
    reason: string,
    restaurantId: string | null,
    branchId: string | null
  ): Promise<void> {
    try {
      const endpoint = `${req.method} ${req.baseUrl}${req.path}`;
      await writeAuditLog(this.prisma, {
        restaurantId,
        branchId,
        actorUserId: req.auth?.user.id ?? null,
        actorRoleCode: req.auth?.user.isSuperAdmin ? 'SUPER_ADMIN' : null,
        action: 'SECURITY_ACCESS_DENIED',
        entityType: 'http_endpoint',
        entityId: endpoint.slice(0, 100),
        afterJson: { reason, endpoint },
        ...extractRequestMeta(req),
      });
    } catch {
      // Never swallow auth denial by failing on secondary audit log write
    }
  }
}
