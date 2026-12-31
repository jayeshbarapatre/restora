import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '@restora/api-client';
import { KeyRound, ShieldOff } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  PageHeader,
  ResponsiveDataView,
  SelectField,
  SkeletonBlock,
  statusTone,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

interface FinancialGrantRow {
  id: string;
  accessLevel: 'READ_ONLY' | 'READ_WRITE';
  reason: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  grantee: {
    id: string;
    fullName: string;
    email: string | null;
    isSuperAdmin: boolean;
  };
  grantedByOwner: { id: string; fullName: string };
}

interface CandidateUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  isSuperAdmin: boolean;
}

export const FinancialGrantsPage: React.FC = () => {
  const { me, selectedRestaurantId, selectedBranchId } = useAuth();
  const queryClient = useQueryClient();

  const isBranchOwnerHere = Boolean(
    me?.assignments.some(
      (a) =>
        a.restaurantId === selectedRestaurantId &&
        a.branchId === selectedBranchId &&
        a.isOwner
    )
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [granteeUserId, setGranteeUserId] = useState('');
  const [accessLevel, setAccessLevel] = useState<'READ_ONLY' | 'READ_WRITE'>('READ_ONLY');
  const [reason, setReason] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);

  const { data: grants, isLoading, error } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'financial-grants'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    retry: false,
    queryFn: () =>
      apiClient.request<FinancialGrantRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/financial-grants`
      ),
  });

  const { data: candidates } = useQuery({
    queryKey: ['restaurants', selectedRestaurantId, 'grant-candidates'],
    enabled: Boolean(selectedRestaurantId && createOpen),
    queryFn: () =>
      apiClient.request<CandidateUser[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/grant-candidates`
      ),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/financial-grants`,
        {
          body: { granteeUserId, accessLevel, reason },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'financial-grants'],
      });
      queryClient.invalidateQueries({ queryKey: ['platform', 'dashboard'] });
      setCreateOpen(false);
      setReason('');
      setGranteeUserId('');
      setFormErr(null);
    },
    onError: (err) => {
      setFormErr(err instanceof Error ? err.message : 'Failed to issue financial grant');
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (grantId: string) =>
      apiClient.request(
        'DELETE',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/financial-grants/${grantId}`
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'financial-grants'],
      });
      queryClient.invalidateQueries({ queryKey: ['platform', 'dashboard'] });
    },
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch first"
        description="Choose a restaurant and branch in the top bar to inspect or manage explicit financial grants."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Explicit Financial Access Grants"
        subtitle="Branch owners strictly control who (including Super Admin) may inspect this branch's private financial records."
        actions={
          isBranchOwnerHere ? (
            <Button
              icon={<KeyRound className="h-4 w-4" />}
              onClick={() => {
                setFormErr(null);
                setCreateOpen(true);
              }}
            >
              Issue Financial Grant
            </Button>
          ) : undefined
        }
      />

      {!isBranchOwnerHere ? (
        <AlertBanner tone="warning" title="Owner-Controlled Financial Privacy">
          Only an owner of this branch can issue or revoke explicit financial access grants. Super Admin cannot self-grant access to private restaurant financial records.
        </AlertBanner>
      ) : null}

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error" title="Backend Access Enforcement">
          {error instanceof ApiClientError
            ? `${error.code}: ${error.message}`
            : (error as Error).message}
        </AlertBanner>
      ) : !grants || grants.length === 0 ? (
        <EmptyState
          title="No explicit financial grants issued"
          description="Only this branch's owner and authorized branch accountant can view financial records until a grant is explicitly issued."
        />
      ) : (
        <ResponsiveDataView
          items={grants}
          getKey={(g) => g.id}
          columns={[
            {
              key: 'grantee',
              header: 'Grantee',
              render: (g) => (
                <div>
                  <div className="flex items-center gap-2 font-medium text-base-content">
                    <span>{g.grantee.fullName}</span>
                    {g.grantee.isSuperAdmin ? (
                      <Badge tone="accent">Super Admin</Badge>
                    ) : null}
                  </div>
                  <div className="text-xs text-base-content/70">
                    {g.grantee.email}
                  </div>
                </div>
              ),
            },
            {
              key: 'level',
              header: 'Access Level',
              render: (g) => (
                <Badge tone={statusTone(g.accessLevel)}>{g.accessLevel}</Badge>
              ),
            },
            {
              key: 'reason',
              header: 'Reason & Granted By',
              render: (g) => (
                <div className="text-xs">
                  <div className="text-base-content">{g.reason}</div>
                  <div className="text-base-content/70">By: {g.grantedByOwner.fullName}</div>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'State',
              render: (g) =>
                g.revokedAt ? (
                  <Badge tone="danger">REVOKED</Badge>
                ) : (
                  <Badge tone="success">ACTIVE</Badge>
                ),
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (g) =>
                !g.revokedAt && isBranchOwnerHere ? (
                  <Button
                    size="sm"
                    variant="danger"
                    icon={<ShieldOff className="h-3.5 w-3.5" />}
                    onClick={() => revokeMutation.mutate(g.id)}
                  >
                    Revoke
                  </Button>
                ) : (
                  <span className="text-xs text-base-content/70">—</span>
                ),
            },
          ]}
          renderMobileCard={(g) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-base-content">{g.grantee.fullName}</div>
                  <div className="text-xs text-base-content/70">{g.grantee.email}</div>
                </div>
                <Badge tone={g.revokedAt ? 'danger' : 'success'}>
                  {g.revokedAt ? 'REVOKED' : g.accessLevel}
                </Badge>
              </div>
              <p className="text-xs text-base-content/70">{g.reason}</p>
              {!g.revokedAt && isBranchOwnerHere ? (
                <Button
                  size="sm"
                  variant="danger"
                  className="w-full"
                  onClick={() => revokeMutation.mutate(g.id)}
                >
                  Revoke Financial Grant
                </Button>
              ) : null}
            </div>
          )}
        />
      )}

      <Card>
        <h2 className="text-sm font-semibold text-base-content">
          Your Received Financial Grants ({me?.financialAccessGrants.length ?? 0})
        </h2>
        {!me?.financialAccessGrants.length ? (
          <p className="mt-1 text-xs text-base-content/70">
            You do not currently hold any third-party branch financial access grants.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-base-300 text-xs">
            {me.financialAccessGrants.map((fg) => (
              <li key={fg.id} className="flex items-center justify-between py-2">
                <span className="font-medium text-base-content">Branch: {fg.branchName}</span>
                <Badge tone={statusTone(fg.accessLevel)}>{fg.accessLevel}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Grant Explicit Branch Financial Access"
        description="Authorize a Super Admin or user to inspect this single branch's financial records."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}

          <SelectField
            label="Recipient User"
            value={granteeUserId}
            onChange={(e) => setGranteeUserId(e.target.value)}
            required
          >
            <option value="">Select user...</option>
            {candidates?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName} ({u.email ?? u.phone}){u.isSuperAdmin ? ' [Super Admin]' : ''}
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Access Level"
            value={accessLevel}
            onChange={(e) =>
              setAccessLevel(e.target.value as 'READ_ONLY' | 'READ_WRITE')
            }
          >
            <option value="READ_ONLY">READ_ONLY (View Only)</option>
            <option value="READ_WRITE">READ_WRITE</option>
          </SelectField>

          <TextField
            label="Audit Reason"
            placeholder="e.g. Monthly tax review with Jayesh"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Grant Access
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
