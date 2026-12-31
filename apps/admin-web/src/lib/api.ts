import { RestoraApiClient } from '@restora/api-client';
import type { PermissionCode } from '@restora/shared-types';

let inMemoryAccessToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let onSessionExpiredCallback: (() => void) | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setOnSessionExpired(cb: (() => void) | null): void {
  onSessionExpiredCallback = cb;
}

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || '/api/v1'
).replace(/\/+$/, '');

export async function refreshAccessTokenSingleFlight(): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Platform': 'ADMIN_WEB',
        },
        credentials: 'include',
        body: JSON.stringify({}),
      });

      if (!response.ok) {
        inMemoryAccessToken = null;
        onSessionExpiredCallback?.();
        return null;
      }

      const json = (await response.json()) as {
        success: boolean;
        data?: { accessToken?: string };
      };
      const nextToken = json.data?.accessToken ?? null;
      inMemoryAccessToken = nextToken;
      if (!nextToken) {
        onSessionExpiredCallback?.();
      }
      return nextToken;
    } catch {
      inMemoryAccessToken = null;
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export const apiClient = new RestoraApiClient({
  baseUrl: API_BASE_URL,
  platform: 'ADMIN_WEB',
  getAccessToken: () => inMemoryAccessToken,
  onUnauthorized: refreshAccessTokenSingleFlight,
});

export function hasBranchPermission(
  me: import('@restora/shared-types').AuthMePayload | null,
  permission: PermissionCode,
  restaurantId?: string | null,
  branchId?: string | null
): boolean {
  if (!me) {
    return false;
  }

  if (me.user.isSuperAdmin) {
    const superNonFin = new Set<PermissionCode>([
      'platform.restaurant:manage',
      'restaurant.profile:manage',
      'branch:create_manage',
      'branch.settings:delivery_upi',
      'user.branch:manage',
      'notification:read',
      'audit_log:read',
      'backup.platform:manage',
    ]);
    if (superNonFin.has(permission)) {
      return true;
    }
    if (branchId) {
      return me.financialAccessGrants.some(
        (g) => g.branchId === branchId && (!restaurantId || g.restaurantId === restaurantId)
      );
    }
    return false;
  }

  return me.assignments.some((a) => {
    if (restaurantId && a.restaurantId !== restaurantId) {
      return false;
    }
    if (branchId && a.branchId !== null && a.branchId !== branchId) {
      return false;
    }
    return a.permissions.includes(permission);
  });
}
