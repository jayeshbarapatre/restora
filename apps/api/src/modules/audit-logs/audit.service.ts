import type { ClientPlatform, Prisma, PrismaClient } from '@prisma/client';

const SENSITIVE_KEYS = new Set([
  'password',
  'newPassword',
  'passwordHash',
  'refreshToken',
  'accessToken',
  'token',
  'tokenHash',
  'secret',
]);

function sanitizeAuditPayload(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditPayload(item) ?? null) as Prisma.InputJsonValue;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else if (v !== undefined) {
        out[k] = sanitizeAuditPayload(v) ?? null;
      }
    }
    return out as Prisma.InputJsonValue;
  }
  return value as Prisma.InputJsonValue;
}

export interface AuditEntryInput {
  restaurantId?: string | null;
  branchId?: string | null;
  actorUserId?: string | null;
  actorRoleCode?: string | null;
  clientPlatform?: ClientPlatform;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeJson?: unknown;
  afterJson?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  correlationId?: string | null;
}

export async function writeAuditLog(
  db: PrismaClient | Prisma.TransactionClient,
  entry: AuditEntryInput
) {
  return db.auditLog.create({
    data: {
      restaurantId: entry.restaurantId ?? null,
      branchId: entry.branchId ?? null,
      actorUserId: entry.actorUserId ?? null,
      actorRoleCode: entry.actorRoleCode ?? null,
      clientPlatform: entry.clientPlatform ?? 'ADMIN_WEB',
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      beforeJson: sanitizeAuditPayload(entry.beforeJson),
      afterJson: sanitizeAuditPayload(entry.afterJson),
      ipAddress: entry.ipAddress ?? null,
      userAgent: entry.userAgent ?? null,
      correlationId: entry.correlationId ?? null,
    },
  });
}
