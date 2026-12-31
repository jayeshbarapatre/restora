import { Prisma, PrismaClient } from '@prisma/client';

let singletonPrisma: PrismaClient | null = null;

export function getPrismaClient(databaseUrl?: string): PrismaClient {
  if (!singletonPrisma) {
    singletonPrisma = new PrismaClient(
      databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined
    );
  }
  return singletonPrisma;
}

export async function disconnectPrisma(): Promise<void> {
  if (singletonPrisma) {
    await singletonPrisma.$disconnect();
    singletonPrisma = null;
  }
}

export interface TenantDbScope {
  userId?: string | null;
  restaurantId?: string | null;
  branchId?: string | null;
  hasFinancialAccess?: boolean;
}

/**
 * Executes database work inside a transaction with PostgreSQL transaction-local
 * session settings (`SET LOCAL`) to support RLS defense-in-depth cleanly with pooling.
 */
export async function withTenantScope<T>(
  prisma: PrismaClient,
  scope: TenantDbScope,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT
        set_config('app.user_id', ${scope.userId ?? ''}, true),
        set_config('app.restaurant_id', ${scope.restaurantId ?? ''}, true),
        set_config('app.branch_id', ${scope.branchId ?? ''}, true),
        set_config('app.has_financial_access', ${scope.hasFinancialAccess ? 'true' : 'false'}, true)
    `;
    return fn(tx);
  });
}
