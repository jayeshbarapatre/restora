import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RbacRoleDetail } from '@restora/shared-types';
import {
  AlertBanner,
  Badge,
  Card,
  PageHeader,
  SkeletonBlock,
  TextField,
} from '../components/ui';
import { apiClient } from '../lib/api';

export const RolesPermissionsPage: React.FC = () => {
  const [search, setSearch] = useState('');

  const { data: roles, isLoading, error } = useQuery({
    queryKey: ['rbac', 'roles'],
    queryFn: () => apiClient.request<RbacRoleDetail[]>('GET', '/rbac/roles'),
  });

  const q = search.trim().toLowerCase();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Roles & Permissions Matrix"
        subtitle="Authoritative server RBAC definitions enforced identically across Admin Panel and Flutter Mobile App."
      />

      <Card>
        <TextField
          label="Filter roles or permission codes"
          placeholder="Search e.g. financial.pnl:read, BRANCH_OWNER, kitchen..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Card>

      {isLoading ? (
        <SkeletonBlock rows={5} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {(roles ?? [])
            .filter((r) => {
              if (!q) return true;
              return (
                r.code.toLowerCase().includes(q) ||
                r.name.toLowerCase().includes(q) ||
                r.permissions.some((p) => p.code.toLowerCase().includes(q))
              );
            })
            .map((role) => (
              <Card key={role.id} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-2.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-ink">{role.name}</h2>
                      <Badge tone="accent">{role.scopeLevel}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-muted">{role.description}</p>
                  </div>
                  <span className="font-mono text-xs text-ink-muted">
                    {role.permissions.length} perms
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {role.permissions.map((perm) => (
                    <span
                      key={perm.id}
                      title={perm.description ?? perm.code}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] ${
                        perm.isFinancial
                          ? 'border-amber-200 bg-amber-50 text-warning'
                          : 'border-border bg-surface-muted text-ink'
                      }`}
                    >
                      {perm.code}
                      {perm.isFinancial ? (
                        <span className="font-sans text-[10px] font-semibold uppercase">
                          FIN
                        </span>
                      ) : null}
                    </span>
                  ))}
                </div>
              </Card>
            ))}
        </div>
      )}
    </div>
  );
};
