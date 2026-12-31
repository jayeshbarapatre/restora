import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthMePayload, PermissionCode } from '@restora/shared-types';
import {
  apiClient,
  hasBranchPermission,
  refreshAccessTokenSingleFlight,
  setAccessToken,
  setOnSessionExpired,
} from '../lib/api';

interface AuthContextValue {
  me: AuthMePayload | null;
  isBootstrapping: boolean;
  isAuthenticated: boolean;
  selectedRestaurantId: string | null;
  selectedBranchId: string | null;
  setSelectedRestaurantId: (id: string | null) => void;
  setSelectedBranchId: (id: string | null) => void;
  login: (identifier: string, password: string) => Promise<AuthMePayload>;
  logout: (allDevices?: boolean) => Promise<void>;
  refreshMe: () => Promise<AuthMePayload | null>;
  can: (permission: PermissionCode, restaurantId?: string | null, branchId?: string | null) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const [me, setMe] = useState<AuthMePayload | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [selectedRestaurantId, setSelectedRestaurantIdState] = useState<string | null>(null);
  const [selectedBranchId, setSelectedBranchIdState] = useState<string | null>(null);

  const syncScopeDefaults = useCallback((payload: AuthMePayload) => {
    setSelectedRestaurantIdState((prev) => {
      if (prev) return prev;
      return payload.assignments[0]?.restaurantId ?? null;
    });
    setSelectedBranchIdState((prev) => {
      if (prev) return prev;
      return payload.assignments[0]?.branchId ?? null;
    });
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const payload = await apiClient.request<AuthMePayload>('GET', '/auth/me');
      setMe(payload);
      syncScopeDefaults(payload);
      return payload;
    } catch {
      return null;
    }
  }, [syncScopeDefaults]);

  useEffect(() => {
    setOnSessionExpired(() => {
      setMe(null);
      setAccessToken(null);
      queryClient.clear();
    });

    let active = true;
    (async () => {
      const restored = await refreshAccessTokenSingleFlight();
      if (restored && active) {
        const profile = await apiClient.request<AuthMePayload>('GET', '/auth/me').catch(() => null);
        if (profile && active) {
          setMe(profile);
          syncScopeDefaults(profile);
        }
      }
      if (active) {
        setIsBootstrapping(false);
      }
    })();

    return () => {
      active = false;
      setOnSessionExpired(null);
    };
  }, [queryClient, syncScopeDefaults]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const res = await apiClient.request<{
        accessToken: string;
        me: AuthMePayload;
      }>('POST', '/auth/login', {
        body: {
          identifier,
          password,
          clientPlatform: 'ADMIN_WEB',
          deviceName: navigator.userAgent.slice(0, 100),
        },
        retryOnUnauthorized: false,
      });

      setAccessToken(res.accessToken);
      setMe(res.me);
      setSelectedRestaurantIdState(res.me.assignments[0]?.restaurantId ?? null);
      setSelectedBranchIdState(res.me.assignments[0]?.branchId ?? null);
      queryClient.clear();
      return res.me;
    },
    [queryClient]
  );

  const logout = useCallback(
    async (allDevices = false) => {
      try {
        await apiClient.request('POST', '/auth/logout', {
          body: { allDevices },
          retryOnUnauthorized: false,
        });
      } finally {
        setAccessToken(null);
        setMe(null);
        setSelectedRestaurantIdState(null);
        setSelectedBranchIdState(null);
        queryClient.clear();
      }
    },
    [queryClient]
  );

  const setSelectedRestaurantId = useCallback(
    (id: string | null) => {
      setSelectedRestaurantIdState(id);
      setSelectedBranchIdState(null);
    },
    []
  );

  const setSelectedBranchId = useCallback((id: string | null) => {
    setSelectedBranchIdState(id);
  }, []);

  const can = useCallback(
    (
      permission: PermissionCode,
      restaurantId = selectedRestaurantId,
      branchId = selectedBranchId
    ) => hasBranchPermission(me, permission, restaurantId, branchId),
    [me, selectedRestaurantId, selectedBranchId]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      me,
      isBootstrapping,
      isAuthenticated: Boolean(me),
      selectedRestaurantId,
      selectedBranchId,
      setSelectedRestaurantId,
      setSelectedBranchId,
      login,
      logout,
      refreshMe,
      can,
    }),
    [
      me,
      isBootstrapping,
      selectedRestaurantId,
      selectedBranchId,
      setSelectedRestaurantId,
      setSelectedBranchId,
      login,
      logout,
      refreshMe,
      can,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
