import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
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
import { apiClient } from '../lib/api';

interface OwnerAssignmentRow {
  id: string;
  restaurantId: string;
  branchId: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'LOCKED';
  user: {
    id: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    status: string;
  };
  restaurant: { id: string; name: string; code: string };
  branch: { id: string; name: string; code: string; status: string } | null;
  role: { code: string; name: string };
}

interface RestaurantOption {
  id: string;
  name: string;
}

interface BranchOption {
  id: string;
  name: string;
  code: string;
}

export const OwnersPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const [restaurantId, setRestaurantId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  const { data: owners, isLoading, error } = useQuery({
    queryKey: ['platform', 'owners', search],
    queryFn: () => {
      const qs = new URLSearchParams({ page: '1', limit: '50' });
      if (search.trim()) qs.set('search', search.trim());
      return apiClient.request<OwnerAssignmentRow[]>(
        'GET',
        `/platform/owners?${qs.toString()}`
      );
    },
  });

  const { data: restaurants } = useQuery({
    queryKey: ['platform', 'restaurants', 'owners-modal'],
    queryFn: () =>
      apiClient.request<RestaurantOption[]>(
        'GET',
        '/platform/restaurants?page=1&limit=100'
      ),
  });

  const { data: branches } = useQuery({
    queryKey: ['restaurants', restaurantId, 'branches', 'owners-modal'],
    enabled: Boolean(restaurantId),
    queryFn: () =>
      apiClient.request<BranchOption[]>(
        'GET',
        `/restaurants/${restaurantId}/branches`
      ),
  });

  const createOwnerMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${restaurantId}/branches/${branchId}/users`,
        {
          body: {
            fullName,
            ...(email.trim() ? { email: email.trim() } : {}),
            ...(phone.trim() ? { phone: phone.trim() } : {}),
            password,
            roleCode: 'BRANCH_OWNER',
            isOwner: true,
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['platform', 'owners'] });
      queryClient.invalidateQueries({ queryKey: ['platform', 'dashboard'] });
      setCreateOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setFormErr(null);
    },
    onError: (err) => {
      setFormErr(err instanceof Error ? err.message : 'Failed to create owner account');
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: (row: OwnerAssignmentRow) =>
      apiClient.request(
        'PATCH',
        `/restaurants/${row.restaurantId}/branches/${row.branchId}/users/${row.id}`,
        {
          body: {
            status: row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['platform', 'owners'] });
    },
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Branch Owner Accounts"
        subtitle="Manage independent branch owner credentials across all restaurants."
        actions={
          <Button
            icon={<Plus className="h-4 w-4" />}
            onClick={() => {
              setFormErr(null);
              if (!restaurantId && restaurants?.[0]) {
                setRestaurantId(restaurants[0].id);
              }
              setCreateOpen(true);
            }}
          >
            Create Owner Account
          </Button>
        }
      />

      <Card>
        <TextField
          label="Search owners"
          placeholder="Search by owner name, email, or phone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Card>

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : !owners || owners.length === 0 ? (
        <EmptyState
          title="No branch owners provisioned"
          description="Create separate owner accounts (for example Dhruv, Nitin, and Dad) bound to each branch."
        />
      ) : (
        <ResponsiveDataView
          items={owners}
          getKey={(o) => o.id}
          columns={[
            {
              key: 'owner',
              header: 'Owner',
              render: (o) => (
                <div>
                  <div className="font-medium text-base-content">{o.user.fullName}</div>
                  <div className="text-xs text-base-content/70">
                    {o.user.email ?? o.user.phone}
                  </div>
                </div>
              ),
            },
            {
              key: 'scope',
              header: 'Restaurant / Branch',
              render: (o) => (
                <div className="text-xs">
                  <div className="font-medium text-base-content">{o.restaurant.name}</div>
                  <div className="text-base-content/70">
                    Branch: {o.branch?.name ?? 'N/A'} ({o.branch?.code})
                  </div>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Assignment',
              render: (o) => <Badge tone={statusTone(o.status)}>{o.status}</Badge>,
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (o) => (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!o.branchId}
                  onClick={() => toggleStatusMutation.mutate(o)}
                >
                  {o.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                </Button>
              ),
            },
          ]}
          renderMobileCard={(o) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-base-content">{o.user.fullName}</div>
                  <div className="text-xs text-base-content/70">
                    {o.user.email ?? o.user.phone}
                  </div>
                </div>
                <Badge tone={statusTone(o.status)}>{o.status}</Badge>
              </div>
              <div className="text-xs text-base-content/70">
                {o.restaurant.name} → {o.branch?.name}
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="w-full"
                disabled={!o.branchId}
                onClick={() => toggleStatusMutation.mutate(o)}
              >
                {o.status === 'ACTIVE' ? 'Deactivate Assignment' : 'Activate Assignment'}
              </Button>
            </div>
          )}
        />
      )}

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Branch Owner Account"
        description="Each owner has an independent password and sees financials strictly for their assigned branch."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createOwnerMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}

          <SelectField
            label="Restaurant"
            value={restaurantId}
            onChange={(e) => {
              setRestaurantId(e.target.value);
              setBranchId('');
            }}
            required
          >
            <option value="">Select restaurant...</option>
            {restaurants?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Assigned Branch"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            required
          >
            <option value="">Select branch...</option>
            {branches?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </SelectField>

          <TextField
            label="Owner Full Name"
            placeholder="Dhruv"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Email"
              type="email"
              placeholder="dhruv@prabhu.local"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <TextField
              label="Phone"
              placeholder="9800000001"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <TextField
            label="Initial Password"
            type="password"
            hint="Min 10 chars with upper, lower, digit, and symbol."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createOwnerMutation.isPending}>
              Create Owner
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
