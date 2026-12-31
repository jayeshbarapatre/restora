import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RoleCode } from '@restora/shared-types';
import { UserPlus } from 'lucide-react';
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

interface BranchAssignmentRow {
  id: string;
  isOwner: boolean;
  status: 'ACTIVE' | 'INACTIVE' | 'LOCKED';
  user: {
    id: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    status: string;
  };
  role: { code: RoleCode; name: string };
}

const ASSIGNABLE_BRANCH_ROLES: RoleCode[] = [
  'BRANCH_OWNER',
  'BRANCH_MANAGER',
  'BRANCH_ACCOUNTANT',
  'CASHIER',
  'KITCHEN_STAFF',
  'DELIVERY_RIDER',
];

export const UsersPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [roleCode, setRoleCode] = useState<RoleCode>('CASHIER');
  const [formErr, setFormErr] = useState<string | null>(null);

  const { data: users, isLoading, error } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'users'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<BranchAssignmentRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/users`
      ),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/users`,
        {
          body: {
            fullName,
            ...(email.trim() ? { email: email.trim() } : {}),
            ...(phone.trim() ? { phone: phone.trim() } : {}),
            password,
            roleCode,
            isOwner: roleCode === 'BRANCH_OWNER',
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'users'],
      });
      setCreateOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setFormErr(null);
    },
    onError: (err) => {
      setFormErr(err instanceof Error ? err.message : 'Failed to create user');
    },
  });

  const updateMutation = useMutation({
    mutationFn: (vars: { assignmentId: string; status: 'ACTIVE' | 'INACTIVE' }) =>
      apiClient.request(
        'PATCH',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/users/${vars.assignmentId}`,
        { body: { status: vars.status } }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'users'],
      });
    },
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch first"
        description="Choose a restaurant and branch in the top bar to manage staff & users."
      />
    );
  }

  const filtered = (users ?? []).filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.user.fullName.toLowerCase().includes(q) ||
      (u.user.email ?? '').toLowerCase().includes(q) ||
      (u.user.phone ?? '').includes(q) ||
      u.role.code.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff & User Management"
        subtitle="Manage branch-scoped users and roles (enforced identically on desktop & mobile)."
        actions={
          <Button
            icon={<UserPlus className="h-4 w-4" />}
            onClick={() => {
              setFormErr(null);
              setCreateOpen(true);
            }}
          >
            Add Branch User
          </Button>
        }
      />

      <Card>
        <TextField
          label="Filter branch staff"
          placeholder="Filter by name, email, phone, or role..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Card>

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No branch staff found"
          description="Add owners, managers, cashiers, kitchen staff, or delivery riders for this branch."
        />
      ) : (
        <ResponsiveDataView
          items={filtered}
          getKey={(u) => u.id}
          columns={[
            {
              key: 'user',
              header: 'Staff Member',
              render: (u) => (
                <div>
                  <div className="font-medium text-base-content">{u.user.fullName}</div>
                  <div className="text-xs text-base-content/70">
                    {u.user.email ?? u.user.phone}
                  </div>
                </div>
              ),
            },
            {
              key: 'role',
              header: 'Role',
              render: (u) => (
                <div className="flex items-center gap-1.5">
                  <Badge tone={u.isOwner ? 'accent' : 'neutral'}>{u.role.code}</Badge>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (u) => <Badge tone={statusTone(u.status)}>{u.status}</Badge>,
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (u) => (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    updateMutation.mutate({
                      assignmentId: u.id,
                      status: u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                    })
                  }
                >
                  {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                </Button>
              ),
            },
          ]}
          renderMobileCard={(u) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-base-content">{u.user.fullName}</div>
                  <div className="text-xs text-base-content/70">
                    {u.user.email ?? u.user.phone}
                  </div>
                </div>
                <Badge tone={statusTone(u.status)}>{u.status}</Badge>
              </div>
              <div className="flex items-center justify-between pt-1">
                <Badge tone={u.isOwner ? 'accent' : 'neutral'}>{u.role.code}</Badge>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    updateMutation.mutate({
                      assignmentId: u.id,
                      status: u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                    })
                  }
                >
                  {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                </Button>
              </div>
            </div>
          )}
        />
      )}

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Branch User"
        description="Assign an operational or financial role scoped strictly to the selected branch."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}

          <TextField
            label="Full Name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <TextField
              label="Phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <SelectField
            label="Branch Role"
            value={roleCode}
            onChange={(e) => setRoleCode(e.target.value as RoleCode)}
          >
            {ASSIGNABLE_BRANCH_ROLES.map((rc) => (
              <option key={rc} value={rc}>
                {rc}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Initial Strong Password"
            type="password"
            hint="Min 10 chars with upper, lower, digit, and special char."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Create User
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
