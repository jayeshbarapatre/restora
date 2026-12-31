import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type {
  AuthMePayload,
  ClientPlatform,
  FinancialAccessLevel,
  PermissionCode,
  RoleCode,
} from '@restora/shared-types';
import {
  AccountLockedError,
  AuthenticationError,
} from '../../common/errors.js';
import type { AppEnv } from '../../config/env.js';
import { writeAuditLog } from '../audit-logs/audit.service.js';
import {
  dummyVerifyPassword,
  hashPassword,
  verifyPassword,
} from './password.service.js';
import type { TokenService } from './token.service.js';

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MINUTES = 15;
const PASSWORD_RESET_TTL_MINUTES = 15;

export interface PasswordResetDeliveryPayload {
  userId: string;
  email: string | null;
  phone: string | null;
  rawToken: string;
  expiresAt: Date;
}

export type PasswordResetNotifier = (
  payload: PasswordResetDeliveryPayload
) => Promise<void> | void;

export interface AuthAuditContext {
  ipAddress: string | null;
  userAgent: string | null;
  correlationId: string | null;
  clientPlatform: ClientPlatform;
}

export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly tokens: TokenService,
    private readonly env: AppEnv,
    private readonly resetNotifier?: PasswordResetNotifier
  ) {}

  public async login(
    input: {
      identifier: string;
      password: string;
      clientPlatform: ClientPlatform;
      deviceName?: string;
    },
    ctx: AuthAuditContext
  ) {
    const normalized = input.identifier.trim();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: normalized.toLowerCase() }, { phone: normalized }],
      },
    });

    if (!user) {
      await dummyVerifyPassword(input.password);
      await writeAuditLog(this.prisma, {
        ...ctx,
        clientPlatform: input.clientPlatform,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        afterJson: { identifier: normalized, reason: 'USER_NOT_FOUND' },
      });
      throw new AuthenticationError(
        'INVALID_CREDENTIALS',
        'Invalid email/phone or password'
      );
    }

    if (user.status === 'INACTIVE') {
      await writeAuditLog(this.prisma, {
        ...ctx,
        actorUserId: user.id,
        clientPlatform: input.clientPlatform,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        afterJson: { reason: 'ACCOUNT_INACTIVE' },
      });
      throw new AuthenticationError('UNAUTHORIZED', 'Account is deactivated');
    }

    const now = new Date();
    if (
      user.status === 'LOCKED' ||
      (user.lockedUntil && user.lockedUntil > now)
    ) {
      await writeAuditLog(this.prisma, {
        ...ctx,
        actorUserId: user.id,
        clientPlatform: input.clientPlatform,
        action: 'AUTH_LOGIN_LOCKED_ATTEMPT',
        entityType: 'user',
        entityId: user.id,
      });
      throw new AccountLockedError();
    }

    const passwordValid = await verifyPassword(user.passwordHash, input.password);
    if (!passwordValid) {
      const nextFailures = user.failedLoginCount + 1;
      const shouldLock = nextFailures >= MAX_FAILED_LOGIN_ATTEMPTS;
      const lockedUntil = shouldLock
        ? new Date(now.getTime() + LOCK_DURATION_MINUTES * 60 * 1000)
        : null;

      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            failedLoginCount: nextFailures,
            lockedUntil,
          },
        });
        await writeAuditLog(tx, {
          ...ctx,
          actorUserId: user.id,
          clientPlatform: input.clientPlatform,
          action: shouldLock ? 'AUTH_ACCOUNT_LOCKED' : 'AUTH_LOGIN_FAILED',
          entityType: 'user',
          entityId: user.id,
          afterJson: {
            failedLoginCount: nextFailures,
            lockedUntil: lockedUntil?.toISOString() ?? null,
          },
        });
      });

      if (shouldLock) {
        throw new AccountLockedError();
      }
      throw new AuthenticationError(
        'INVALID_CREDENTIALS',
        'Invalid email/phone or password'
      );
    }

    const rawRefreshToken = this.tokens.generateOpaqueToken();
    const refreshTokenHash = this.tokens.hashOpaqueToken(rawRefreshToken);
    const tokenFamilyId = crypto.randomUUID();
    const refreshExpiresAt = new Date(
      now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    const session = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: now,
        },
      });

      const createdSession = await tx.refreshSession.create({
        data: {
          userId: user.id,
          tokenHash: refreshTokenHash,
          tokenFamilyId,
          clientType: input.clientPlatform,
          deviceName: input.deviceName ?? null,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          expiresAt: refreshExpiresAt,
        },
      });

      await writeAuditLog(tx, {
        ...ctx,
        actorUserId: user.id,
        actorRoleCode: user.isSuperAdmin ? 'SUPER_ADMIN' : null,
        clientPlatform: input.clientPlatform,
        action: 'AUTH_LOGIN_SUCCESS',
        entityType: 'refresh_session',
        entityId: createdSession.id,
        afterJson: { clientPlatform: input.clientPlatform },
      });

      return createdSession;
    });

    const accessToken = await this.tokens.signAccessToken({
      userId: user.id,
      sessionId: session.id,
      tokenVersion: user.tokenVersion,
    });

    const me = await this.getAuthMe(user.id);

    return {
      accessToken,
      expiresInSeconds: this.env.JWT_ACCESS_TTL_SECONDS,
      rawRefreshToken,
      refreshExpiresAt,
      me,
    };
  }

  public async refresh(rawRefreshToken: string, ctx: AuthAuditContext) {
    const tokenHash = this.tokens.hashOpaqueToken(rawRefreshToken);
    const existing = await this.prisma.refreshSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing) {
      throw new AuthenticationError('UNAUTHORIZED', 'Invalid refresh session');
    }

    // Reuse detection: previously rotated/revoked token presented again
    if (existing.revokedAt !== null) {
      await this.prisma.$transaction(async (tx) => {
        await tx.refreshSession.updateMany({
          where: {
            tokenFamilyId: existing.tokenFamilyId,
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
        await writeAuditLog(tx, {
          ...ctx,
          actorUserId: existing.userId,
          action: 'AUTH_REFRESH_REUSE_DETECTED',
          entityType: 'refresh_session',
          entityId: existing.id,
          afterJson: { tokenFamilyId: existing.tokenFamilyId },
        });
      });
      throw new AuthenticationError(
        'UNAUTHORIZED',
        'Refresh token reuse detected; session family revoked'
      );
    }

    const now = new Date();
    if (existing.expiresAt <= now) {
      throw new AuthenticationError('TOKEN_EXPIRED', 'Refresh session expired');
    }

    if (existing.user.status !== 'ACTIVE') {
      throw new AuthenticationError('UNAUTHORIZED', 'Account is not active');
    }

    const nextRawRefreshToken = this.tokens.generateOpaqueToken();
    const nextTokenHash = this.tokens.hashOpaqueToken(nextRawRefreshToken);
    const nextExpiresAt = new Date(
      now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    const newSession = await this.prisma.$transaction(async (tx) => {
      await tx.refreshSession.update({
        where: { id: existing.id },
        data: { revokedAt: now },
      });

      const created = await tx.refreshSession.create({
        data: {
          userId: existing.userId,
          tokenHash: nextTokenHash,
          tokenFamilyId: existing.tokenFamilyId,
          clientType: existing.clientType,
          deviceName: existing.deviceName,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          expiresAt: nextExpiresAt,
        },
      });

      await writeAuditLog(tx, {
        ...ctx,
        actorUserId: existing.userId,
        action: 'AUTH_TOKEN_REFRESHED',
        entityType: 'refresh_session',
        entityId: created.id,
      });

      return created;
    });

    const accessToken = await this.tokens.signAccessToken({
      userId: existing.userId,
      sessionId: newSession.id,
      tokenVersion: existing.user.tokenVersion,
    });

    return {
      accessToken,
      expiresInSeconds: this.env.JWT_ACCESS_TTL_SECONDS,
      rawRefreshToken: nextRawRefreshToken,
      refreshExpiresAt: nextExpiresAt,
      clientType: existing.clientType,
    };
  }

  public async logout(
    params: {
      userId?: string;
      sessionId?: string;
      rawRefreshToken?: string;
      allDevices?: boolean;
    },
    ctx: AuthAuditContext
  ): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      let targetUserId = params.userId ?? null;

      if (params.allDevices && targetUserId) {
        await tx.refreshSession.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.user.update({
          where: { id: targetUserId },
          data: { tokenVersion: { increment: 1 } },
        });
      } else if (params.rawRefreshToken) {
        const tokenHash = this.tokens.hashOpaqueToken(params.rawRefreshToken);
        const session = await tx.refreshSession.findUnique({
          where: { tokenHash },
        });
        if (session) {
          targetUserId = session.userId;
          if (!session.revokedAt) {
            await tx.refreshSession.update({
              where: { id: session.id },
              data: { revokedAt: now },
            });
          }
        }
      } else if (params.sessionId) {
        const session = await tx.refreshSession.findUnique({
          where: { id: params.sessionId },
        });
        if (session && !session.revokedAt) {
          targetUserId = session.userId;
          await tx.refreshSession.update({
            where: { id: session.id },
            data: { revokedAt: now },
          });
        }
      }

      if (targetUserId) {
        await writeAuditLog(tx, {
          ...ctx,
          actorUserId: targetUserId,
          action: params.allDevices ? 'AUTH_LOGOUT_ALL' : 'AUTH_LOGOUT',
          entityType: 'refresh_session',
          entityId: params.sessionId ?? null,
        });
      }
    });
  }

  public async requestPasswordReset(
    identifier: string,
    ctx: AuthAuditContext,
    issuedByUserId?: string
  ): Promise<void> {
    const normalized = identifier.trim();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: normalized.toLowerCase() }, { phone: normalized }],
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      return;
    }

    const rawToken = this.tokens.generateOpaqueToken();
    const tokenHash = this.tokens.hashOpaqueToken(rawToken);
    const expiresAt = new Date(
      Date.now() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });

      const record = await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          issuedByUserId: issuedByUserId ?? null,
          requestedIp: ctx.ipAddress,
          expiresAt,
        },
      });

      await writeAuditLog(tx, {
        ...ctx,
        actorUserId: issuedByUserId ?? user.id,
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        entityType: 'password_reset_token',
        entityId: record.id,
        afterJson: { targetUserId: user.id, expiresAt: expiresAt.toISOString() },
      });
    });

    if (this.resetNotifier) {
      await this.resetNotifier({
        userId: user.id,
        email: user.email,
        phone: user.phone,
        rawToken,
        expiresAt,
      });
    }
  }

  public async confirmPasswordReset(
    input: { token: string; newPassword: string },
    ctx: AuthAuditContext
  ): Promise<void> {
    const tokenHash = this.tokens.hashOpaqueToken(input.token);
    const resetRecord = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    const now = new Date();
    if (
      !resetRecord ||
      resetRecord.usedAt !== null ||
      resetRecord.expiresAt <= now
    ) {
      throw new AuthenticationError(
        'UNAUTHORIZED',
        'Password reset token is invalid or expired'
      );
    }

    const newPasswordHash = await hashPassword(input.newPassword);

    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.update({
        where: { id: resetRecord.id },
        data: { usedAt: now },
      });

      await tx.user.update({
        where: { id: resetRecord.userId },
        data: {
          passwordHash: newPasswordHash,
          tokenVersion: { increment: 1 },
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });

      await tx.refreshSession.updateMany({
        where: { userId: resetRecord.userId, revokedAt: null },
        data: { revokedAt: now },
      });

      await writeAuditLog(tx, {
        ...ctx,
        actorUserId: resetRecord.userId,
        action: 'AUTH_PASSWORD_RESET_COMPLETED',
        entityType: 'user',
        entityId: resetRecord.userId,
      });
    });
  }

  public async getAuthMe(userId: string): Promise<AuthMePayload> {
    const now = new Date();
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        branchAssignments: {
          where: { status: 'ACTIVE' },
          include: {
            restaurant: true,
            branch: true,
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
          include: { targetBranch: true },
        },
        receivedFinancialGrants: {
          where: {
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          include: { branch: true },
        },
      },
    });

    if (!user) {
      throw new AuthenticationError('UNAUTHORIZED', 'User not found');
    }

    return {
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        isSuperAdmin: user.isSuperAdmin,
        status: user.status,
      },
      assignments: user.branchAssignments.map((a) => ({
        id: a.id,
        restaurantId: a.restaurantId,
        restaurantName: a.restaurant.name,
        restaurantSlug: a.restaurant.slug,
        branchId: a.branchId,
        branchName: a.branch?.name ?? null,
        branchSlug: a.branch?.slug ?? null,
        roleCode: a.role.code as RoleCode,
        isOwner: a.isOwner,
        permissions: a.role.permissions.map(
          (rp) => rp.permission.code as PermissionCode
        ),
      })),
      crossBranchViewGrants: user.receivedCrossBranchGrants.map((g) => ({
        id: g.id,
        restaurantId: g.restaurantId,
        targetBranchId: g.targetBranchId,
        targetBranchName: g.targetBranch.name,
        allowedModules: g.allowedModules,
        expiresAt: g.expiresAt ? g.expiresAt.toISOString() : null,
      })),
      financialAccessGrants: user.receivedFinancialGrants.map((g) => ({
        id: g.id,
        restaurantId: g.restaurantId,
        branchId: g.branchId,
        branchName: g.branch.name,
        accessLevel: g.accessLevel as FinancialAccessLevel,
        expiresAt: g.expiresAt ? g.expiresAt.toISOString() : null,
      })),
    };
  }

  public async updateProfile(
    userId: string,
    input: { fullName: string; phone?: string | null },
    ctx: AuthAuditContext
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id: userId } });
      if (!existing) {
        throw new AuthenticationError('UNAUTHORIZED', 'User not found');
      }

      const next = await tx.user.update({
        where: { id: userId },
        data: {
          fullName: input.fullName,
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          isSuperAdmin: true,
          status: true,
        },
      });

      await writeAuditLog(tx, {
        ...ctx,
        actorUserId: userId,
        action: 'AUTH_PROFILE_UPDATED',
        entityType: 'user',
        entityId: userId,
        beforeJson: { fullName: existing.fullName, phone: existing.phone },
        afterJson: { fullName: next.fullName, phone: next.phone },
      });

      return next;
    });

    return updated;
  }

  public async changePassword(
    userId: string,
    currentSessionId: string,
    input: { currentPassword: string; newPassword: string },
    ctx: AuthAuditContext
  ): Promise<{ accessToken: string; expiresInSeconds: number }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new AuthenticationError('UNAUTHORIZED', 'User not found');
    }

    const valid = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!valid) {
      throw new AuthenticationError(
        'INVALID_CREDENTIALS',
        'Current password is incorrect'
      );
    }

    const nextHash = await hashPassword(input.newPassword);
    const now = new Date();

    const updatedUser = await this.prisma.$transaction(async (tx) => {
      const nextUser = await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash: nextHash,
          tokenVersion: { increment: 1 },
        },
      });

      await tx.refreshSession.updateMany({
        where: {
          userId,
          id: { not: currentSessionId },
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      await tx.notification.create({
        data: {
          userId,
          type: 'SECURITY_PASSWORD_CHANGED',
          title: 'Account password updated',
          body: 'Your account password was changed and other active sessions were revoked.',
        },
      });

      await writeAuditLog(tx, {
        ...ctx,
        actorUserId: userId,
        action: 'AUTH_PASSWORD_CHANGED',
        entityType: 'user',
        entityId: userId,
      });

      return nextUser;
    });

    const accessToken = await this.tokens.signAccessToken({
      userId,
      sessionId: currentSessionId,
      tokenVersion: updatedUser.tokenVersion,
    });

    return {
      accessToken,
      expiresInSeconds: this.env.JWT_ACCESS_TTL_SECONDS,
    };
  }

  public async listActiveSessions(userId: string, currentSessionId: string) {
    const now = new Date();
    const sessions = await this.prisma.refreshSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        clientType: true,
        deviceName: true,
        ipAddress: true,
        userAgent: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    return sessions.map((s) => ({
      ...s,
      isCurrent: s.id === currentSessionId,
    }));
  }

  public async revokeSession(
    userId: string,
    targetSessionId: string,
    ctx: AuthAuditContext
  ): Promise<void> {
    const session = await this.prisma.refreshSession.findFirst({
      where: { id: targetSessionId, userId, revokedAt: null },
    });
    if (!session) {
      return;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.refreshSession.update({
        where: { id: targetSessionId },
        data: { revokedAt: new Date() },
      });

      await writeAuditLog(tx, {
        ...ctx,
        actorUserId: userId,
        action: 'AUTH_SESSION_REVOKED',
        entityType: 'refresh_session',
        entityId: targetSessionId,
      });
    });
  }
}
