import type { Express } from 'express';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { parseEnv, type AppEnv } from '../../src/config/env.js';
import { seedRbacCatalog } from '../../prisma/seed.js';
import type { PasswordResetDeliveryPayload } from '../../src/modules/auth/auth.service.js';
import type { PushSender } from '../../src/modules/notifications/fcm.sender.js';
import type { RoadRoutingProvider } from '../../src/modules/delivery/delivery.service.js';

export interface TestContext {
  prisma: PrismaClient;
  app: Express;
  env: AppEnv;
  resetPayloads: PasswordResetDeliveryPayload[];
  createCustomApp: (
    overrides?: Partial<Record<string, string>>,
    deps?: { roadRoutingProvider?: RoadRoutingProvider; pushSender?: PushSender }
  ) => Express;
}

export async function resetTestDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      advance_order_reminders,
      order_corrections,
      order_delivery_dispatches,
      payment_transactions,
      order_status_histories,
      order_items,
      orders,
      customer_addresses,
      customers,
      customer_branch_migration_issues,
      branch_delivery_configs,
      branch_menu_items,
      recipe_ingredients,
      recipes,
      menu_items,
      supplier_payments,
      purchase_order_items,
      purchase_orders,
      suppliers,
      inventory_ledger,
      inventory_items,
      payroll_payments,
      payroll_entries,
      payroll_runs,
      attendance_records,
      staff_transfer_histories,
      staff_profiles,
      expenses,
      manual_sale_entries,
      branch_sales_targets,
      notifications,
      idempotency_records,
      backup_jobs,
      audit_logs,
      daily_sales_closes,
      financial_access_grants,
      cross_branch_view_grants,
      user_branch_assignments,
      password_reset_tokens,
      refresh_sessions,
      branches,
      restaurants,
      users
    RESTART IDENTITY CASCADE
  `);
}

export async function createTestContext(): Promise<TestContext> {
  const databaseUrl =
    process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL or TEST_DATABASE_URL must be set to run integration tests'
    );
  }

  const baseEnvConfig: Record<string, string> = {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: databaseUrl,
    JWT_ACCESS_SECRET:
      'restora-test-suite-signing-secret-must-be-at-least-32-chars',
    JWT_ACCESS_TTL_SECONDS: '900',
    JWT_ISSUER: 'restora-api-test',
    JWT_AUDIENCE: 'restora-clients-test',
    REFRESH_TOKEN_TTL_DAYS: '7',
    COOKIE_SECURE: 'false',
    COOKIE_SAME_SITE: 'lax',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_MAX_REQUESTS: '2000',
    AUTH_RATE_LIMIT_MAX: '500',
  };

  const env = parseEnv(baseEnvConfig);
  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
  });
  await prisma.$connect();

  const resetPayloads: PasswordResetDeliveryPayload[] = [];

  const createCustomApp = (
    overrides?: Partial<Record<string, string>>,
    deps?: { roadRoutingProvider?: RoadRoutingProvider; pushSender?: PushSender }
  ) => {
    const customEnv = parseEnv({ ...baseEnvConfig, ...overrides });
    return createApp({
      env: customEnv,
      prisma,
      passwordResetNotifier: (payload) => {
        resetPayloads.push(payload);
      },
      roadRoutingProvider: deps?.roadRoutingProvider,
      pushSender: deps?.pushSender,
    });
  };

  const app = createCustomApp();

  await resetTestDatabase(prisma);
  await seedRbacCatalog(prisma);

  return { prisma, app, env, resetPayloads, createCustomApp };
}
