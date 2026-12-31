import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertBanner,
  Badge,
  Card,
  EmptyState,
  PageHeader,
  ResponsiveDataView,
  SkeletonBlock,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  clientPlatform: string;
  actorUserId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export const AuditLogsPage: React.FC = () => {
  const { me, selectedRestaurantId, selectedBranchId } = useAuth();
  const isSuperAdmin = Boolean(me?.user.isSuperAdmin);
  const [search, setSearch] = useState('');

  const endpoint = isSuperAdmin
    ? `/platform/audit-logs?page=1&limit=50${
        search.trim() ? `&search=${encodeURIComponent(search.trim())}` : ''
      }`
    : selectedRestaurantId && selectedBranchId
    ? `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/audit-logs?page=1&limit=50`
    : null;

  const { data: logs, isLoading, error } = useQuery({
    queryKey: ['audit-logs', isSuperAdmin ? 'platform' : selectedBranchId, search],
    enabled: Boolean(endpoint),
    queryFn: () => apiClient.request<AuditLogRow[]>('GET', endpoint!),
  });

  const q = search.trim().toLowerCase();
  const filtered = (logs ?? []).filter((l) => {
    if (!q || isSuperAdmin) return true;
    return (
      l.action.toLowerCase().includes(q) ||
      l.entityType.toLowerCase().includes(q) ||
      (l.entityId ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Immutable Audit Logs"
        subtitle={
          isSuperAdmin
            ? 'Platform operational & security audit events (financial records automatically excluded).'
            : 'Branch-scoped immutable audit trail.'
        }
      />

      <Card>
        <TextField
          label="Search audit events"
          placeholder="Search action, entity type, or entity ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Card>

      {!endpoint ? (
        <EmptyState
          title="Select a branch"
          description="Select an authorized branch in the top bar to inspect its audit log."
        />
      ) : isLoading ? (
        <SkeletonBlock rows={5} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No audit records matched"
          description="Actions such as logins, branch changes, grants, and denied requests appear here."
        />
      ) : (
        <ResponsiveDataView
          items={filtered}
          getKey={(l) => l.id}
          columns={[
            {
              key: 'action',
              header: 'Action',
              render: (l) => (
                <Badge
                  tone={
                    l.action.includes('DENIED') || l.action.includes('LOCKED')
                      ? 'danger'
                      : 'accent'
                  }
                >
                  {l.action}
                </Badge>
              ),
            },
            {
              key: 'entity',
              header: 'Entity',
              render: (l) => (
                <div className="font-mono text-xs">
                  <div className="text-base-content">{l.entityType}</div>
                  <div className="text-base-content/70">{l.entityId ?? '—'}</div>
                </div>
              ),
            },
            {
              key: 'platform',
              header: 'Source',
              render: (l) => (
                <span className="font-mono text-xs text-base-content/70">
                  {l.clientPlatform}
                </span>
              ),
            },
            {
              key: 'time',
              header: 'Timestamp',
              render: (l) => (
                <span className="text-xs text-base-content/70 tabular-nums">
                  {new Date(l.createdAt).toLocaleString()}
                </span>
              ),
            },
          ]}
          renderMobileCard={(l) => (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Badge
                  tone={
                    l.action.includes('DENIED') || l.action.includes('LOCKED')
                      ? 'danger'
                      : 'accent'
                  }
                >
                  {l.action}
                </Badge>
                <span className="font-mono text-[11px] text-base-content/70">
                  {l.clientPlatform}
                </span>
              </div>
              <div className="font-mono text-xs text-base-content">
                {l.entityType} {l.entityId ? `· ${l.entityId.slice(0, 12)}` : ''}
              </div>
              <div className="text-[11px] text-base-content/70 tabular-nums">
                {new Date(l.createdAt).toLocaleString()}
              </div>
            </div>
          )}
        />
      )}
    </div>
  );
};
