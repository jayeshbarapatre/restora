import express, { type Express } from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import type { PrismaClient } from '@prisma/client';
import type { AppEnv } from './config/env.js';
import { createLogger, type AppLogger } from './config/logger.js';
import { AuthorizationError, NotFoundError } from './common/errors.js';
import { sendSuccess } from './common/http.js';
import { openApiSpec } from './docs/openapi.js';
import { AuthMiddleware } from './middleware/auth-rbac.js';
import { createErrorHandler } from './middleware/error-handler.js';
import { requestContextMiddleware } from './middleware/request-context.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import {
  AuthService,
  type PasswordResetNotifier,
} from './modules/auth/auth.service.js';
import { TokenService } from './modules/auth/token.service.js';
import { createCustomersRouter } from './modules/customers/customers.routes.js';
import { createBranchMenuRouter } from './modules/menu/branch-menu.routes.js';
import { createBranchRouter } from './modules/branches/branch.routes.js';
import {
  HttpOsrmRoutingProvider,
  type RoadRoutingProvider,
} from './modules/delivery/delivery.service.js';
import {
  FcmPushSender,
  parseServiceAccount,
  type PushSender,
} from './modules/notifications/fcm.sender.js';
import { createNotificationRouter } from './modules/notifications/notification.routes.js';
import { PushService } from './modules/notifications/push.service.js';
import { createHrPayrollRouter } from './modules/operations/hr-payroll.routes.js';
import { createInventoryRecipesRouter } from './modules/operations/inventory-recipes.routes.js';
import { createSalesExpensesRouter } from './modules/operations/sales-expenses.routes.js';
import { createPlatformRouter } from './modules/platform/platform.routes.js';
import { createPublicOrderingRouter } from './modules/public-ordering/public-ordering.routes.js';
import { createOrdersRouter } from './modules/orders/orders.routes.js';
import { createRbacRouter } from './modules/rbac/rbac.routes.js';
import { createRestaurantRouter } from './modules/restaurants/restaurant.routes.js';

export interface CreateAppOptions {
  env: AppEnv;
  prisma: PrismaClient;
  passwordResetNotifier?: PasswordResetNotifier;
  roadRoutingProvider?: RoadRoutingProvider;
  pushSender?: PushSender;
}

/** A bad Firebase key switches push off instead of taking ordering down. */
function createPushSender(env: AppEnv, logger: AppLogger): PushSender | null {
  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON.trim()) {
    logger.info('FIREBASE_SERVICE_ACCOUNT_JSON is not set; push notifications are off');
    return null;
  }
  try {
    return new FcmPushSender(parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT_JSON));
  } catch (err) {
    logger.error({ err }, 'Push notifications are off');
    return null;
  }
}

export function createApp(options: CreateAppOptions): Express {
  const { env, prisma, passwordResetNotifier } = options;
  const roadRoutingProvider =
    options.roadRoutingProvider ?? new HttpOsrmRoutingProvider(env.OSRM_BASE_URL);
  const app = express();
  const logger = createLogger(env.LOG_LEVEL, env.APP_NAME);

  app.disable('x-powered-by');
  app.use(requestContextMiddleware);

  // Use relaxed CSP only on Swagger UI docs path; strict defaults everywhere else
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/v1/docs')) {
      helmet({ contentSecurityPolicy: false })(req, res, next);
      return;
    }
    helmet()(req, res, next);
  });

  const allowedOrigins = new Set(
    env.CORS_ALLOWED_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean)
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(
          new AuthorizationError('FORBIDDEN', 'Origin not allowed by CORS policy')
        );
      },
      credentials: true,
    })
  );

  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).requestId,
      autoLogging: env.NODE_ENV !== 'test',
    })
  );

  app.use(
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      max: env.RATE_LIMIT_MAX_REQUESTS,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => req.path === '/api/v1/health',
    })
  );

  const tokenService = new TokenService(env);
  const authMiddleware = new AuthMiddleware(prisma, tokenService);
  const authService = new AuthService(
    prisma,
    tokenService,
    env,
    passwordResetNotifier
  );

  const pushService = new PushService(
    prisma,
    options.pushSender ?? createPushSender(env, logger),
    logger
  );

  // Health & Readiness
  app.get('/api/v1/health', async (_req, res, next) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      sendSuccess(res, 200, {
        status: 'ok',
        database: 'connected',
      });
    } catch (error) {
      next(error);
    }
  });

  // API Documentation (OpenAPI JSON + Swagger UI)
  app.get('/api/v1/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Core Domain Routers
  app.use(
    '/api/v1/public',
    createPublicOrderingRouter(prisma, roadRoutingProvider, pushService)
  );
  app.use('/api/v1/auth', createAuthRouter(authService, authMiddleware, env));
  app.use('/api/v1/rbac', createRbacRouter(prisma, authMiddleware));
  app.use(
    '/api/v1/notifications',
    createNotificationRouter(prisma, authMiddleware, pushService)
  );
  app.use('/api/v1/platform', createPlatformRouter(prisma, authMiddleware));
  app.use('/api/v1/restaurants', createRestaurantRouter(prisma, authMiddleware));
  app.use('/api/v1/restaurants', createBranchRouter(prisma, authMiddleware));
  app.use('/api/v1/restaurants', createSalesExpensesRouter(prisma, authMiddleware));
  app.use('/api/v1/restaurants', createHrPayrollRouter(prisma, authMiddleware));
  app.use('/api/v1/restaurants', createInventoryRecipesRouter(prisma, authMiddleware));
  app.use('/api/v1/restaurants', createOrdersRouter(prisma, authMiddleware));
  app.use('/api/v1/restaurants', createCustomersRouter(prisma, authMiddleware));
  app.use('/api/v1/restaurants', createBranchMenuRouter(prisma, authMiddleware));

  app.use((_req, _res, next) => {
    next(new NotFoundError('API endpoint not found'));
  });

  app.use(createErrorHandler(logger, env.NODE_ENV === 'production'));

  return app;
}
