import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  changePasswordSchema,
  loginSchema,
  logoutSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  refreshTokenSchema,
  updateProfileSchema,
  uuidSchema,
} from '@restora/shared-validation';
import { z } from 'zod';
import { AuthenticationError } from '../../common/errors.js';
import {
  asyncHandler,
  extractRequestMeta,
  getRouteParam,
  sendSuccess,
} from '../../common/http.js';
import type { AppEnv } from '../../config/env.js';
import { validateRequest } from '../../middleware/validate.js';
import type { AuthMiddleware } from '../../middleware/auth-rbac.js';
import type { AuthService } from './auth.service.js';

const REFRESH_COOKIE_NAME = 'restora_refresh_token';

function setRefreshCookie(
  res: import('express').Response,
  token: string,
  expiresAt: Date,
  env: AppEnv
) {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/api/v1/auth',
    expires: expiresAt,
  });
}

function clearRefreshCookie(res: import('express').Response, env: AppEnv) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/api/v1/auth',
  });
}

export function createAuthRouter(
  authService: AuthService,
  authMiddleware: AuthMiddleware,
  env: AppEnv
): Router {
  const router = Router();

  const authRateLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many authentication attempts. Please try again later.',
        requestId: 'rate-limit',
      },
    },
  });

  router.post(
    '/login',
    authRateLimiter,
    validateRequest({ body: loginSchema }),
    asyncHandler(async (req, res) => {
      const ctx = extractRequestMeta(req);
      const result = await authService.login(req.body, ctx);

      if (req.body.clientPlatform === 'ADMIN_WEB') {
        setRefreshCookie(
          res,
          result.rawRefreshToken,
          result.refreshExpiresAt,
          env
        );
      }

      sendSuccess(res, 200, {
        accessToken: result.accessToken,
        expiresInSeconds: result.expiresInSeconds,
        ...(req.body.clientPlatform !== 'ADMIN_WEB'
          ? { refreshToken: result.rawRefreshToken }
          : {}),
        me: result.me,
      });
    })
  );

  router.post(
    '/refresh',
    authRateLimiter,
    validateRequest({ body: refreshTokenSchema }),
    asyncHandler(async (req, res) => {
      const ctx = extractRequestMeta(req);
      const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as
        | string
        | undefined;
      const rawToken = cookieToken ?? req.body?.refreshToken;

      if (!rawToken) {
        throw new AuthenticationError('UNAUTHORIZED', 'Refresh token is missing');
      }

      const result = await authService.refresh(rawToken, ctx);

      if (result.clientType === 'ADMIN_WEB') {
        setRefreshCookie(
          res,
          result.rawRefreshToken,
          result.refreshExpiresAt,
          env
        );
      }

      sendSuccess(res, 200, {
        accessToken: result.accessToken,
        expiresInSeconds: result.expiresInSeconds,
        ...(result.clientType !== 'ADMIN_WEB'
          ? { refreshToken: result.rawRefreshToken }
          : {}),
      });
    })
  );

  router.post(
    '/logout',
    authMiddleware.optionalAuth,
    validateRequest({ body: logoutSchema }),
    asyncHandler(async (req, res) => {
      const ctx = extractRequestMeta(req);
      const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as
        | string
        | undefined;
      await authService.logout(
        {
          userId: req.auth?.user.id,
          sessionId: req.auth?.sessionId,
          rawRefreshToken: cookieToken ?? req.body?.refreshToken,
          allDevices: req.body?.allDevices ?? false,
        },
        ctx
      );
      clearRefreshCookie(res, env);
      sendSuccess(res, 200, { loggedOut: true });
    })
  );

  router.post(
    '/password-reset/request',
    authRateLimiter,
    validateRequest({ body: passwordResetRequestSchema }),
    asyncHandler(async (req, res) => {
      const ctx = extractRequestMeta(req);
      await authService.requestPasswordReset(req.body.identifier, ctx);
      sendSuccess(res, 202, {
        message:
          'If an active account matches the supplied identifier, password reset instructions have been queued.',
      });
    })
  );

  router.post(
    '/password-reset/confirm',
    authRateLimiter,
    validateRequest({ body: passwordResetConfirmSchema }),
    asyncHandler(async (req, res) => {
      const ctx = extractRequestMeta(req);
      await authService.confirmPasswordReset(req.body, ctx);
      clearRefreshCookie(res, env);
      sendSuccess(res, 200, { passwordReset: true });
    })
  );

  router.get(
    '/me',
    authMiddleware.requireAuth,
    asyncHandler(async (req, res) => {
      const me = await authService.getAuthMe(req.auth!.user.id);
      sendSuccess(res, 200, me);
    })
  );

  router.patch(
    '/profile',
    authMiddleware.requireAuth,
    validateRequest({ body: updateProfileSchema }),
    asyncHandler(async (req, res) => {
      const ctx = extractRequestMeta(req);
      const updated = await authService.updateProfile(
        req.auth!.user.id,
        req.body,
        ctx
      );
      sendSuccess(res, 200, updated);
    })
  );

  router.post(
    '/change-password',
    authMiddleware.requireAuth,
    validateRequest({ body: changePasswordSchema }),
    asyncHandler(async (req, res) => {
      const ctx = extractRequestMeta(req);
      const tokens = await authService.changePassword(
        req.auth!.user.id,
        req.auth!.sessionId,
        req.body,
        ctx
      );
      sendSuccess(res, 200, tokens);
    })
  );

  router.get(
    '/sessions',
    authMiddleware.requireAuth,
    asyncHandler(async (req, res) => {
      const sessions = await authService.listActiveSessions(
        req.auth!.user.id,
        req.auth!.sessionId
      );
      sendSuccess(res, 200, sessions);
    })
  );

  router.delete(
    '/sessions/:sessionId',
    authMiddleware.requireAuth,
    validateRequest({ params: z.object({ sessionId: uuidSchema }) }),
    asyncHandler(async (req, res) => {
      const ctx = extractRequestMeta(req);
      const sessionId = getRouteParam(req, 'sessionId');
      await authService.revokeSession(req.auth!.user.id, sessionId, ctx);
      sendSuccess(res, 200, { revoked: true });
    })
  );

  return router;
}
