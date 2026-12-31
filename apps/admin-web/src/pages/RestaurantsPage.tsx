import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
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

interface RestaurantRow {
  id: string;
  name: string;
  slug: string;
  code: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  currency: string;
  timezone: string;
  createdAt: string;
  _count: { branches: number };
}

export const RestaurantsPage: React.FC = () => {
  const { setSelectedRestaurantId } = useAuth();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [code, setCode] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [currency, setCurrency] = useState('INR');
  const [formErr, setFormErr] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['platform', 'restaurants', search, statusFilter],
    queryFn: () => {
      const qs = new URLSearchParams({ page: '1', limit: '50' });
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      return apiClient.request<RestaurantRow[]>(
        'GET',
        `/platform/restaurants?${qs.toString()}`
      );
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.request<RestaurantRow>('POST', '/platform/restaurants', {
        body: { name, slug, code: code.toUpperCase(), timezone, currency },
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['platform'] });
      setSelectedRestaurantId(created.id);
      setCreateOpen(false);
      setName('');
      setSlug('');
      setCode('');
      setFormErr(null);
    },
    onError: (err) => {
      setFormErr(err instanceof Error ? err.message : 'Failed to create restaurant');
    },
  });

  const statusMutation = useMutation({
    mutationFn: (vars: { id: string; status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED' }) =>
      apiClient.request('PATCH', `/platform/restaurants/${vars.id}/status`, {
        body: { status: vars.status },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['platform'] });
    },
  });

  const handleNameChange = (val: string) => {
    setName(val);
    if (!slug || slug === name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')) {
      setSlug(
        val
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
      );
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Restaurants"
        subtitle="Create and manage unlimited independent tenant restaurants."
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
            New Restaurant
          </Button>
        }
      />

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <TextField
              label="Search restaurants"
              placeholder="Search by name, slug, or code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <SelectField
            label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="SUSPENDED">SUSPENDED</option>
            <option value="ARCHIVED">ARCHIVED</option>
          </SelectField>
        </div>
      </Card>

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : !data || data.length === 0 ? (
        <EmptyState
          title="No restaurants found"
          description="Create your first restaurant (such as Prabhu Egg Center) dynamically using the button above."
          action={
            <Button icon={<Search className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
              Create Restaurant
            </Button>
          }
        />
      ) : (
        <ResponsiveDataView
          items={data}
          getKey={(r) => r.id}
          columns={[
            {
              key: 'name',
              header: 'Restaurant',
              render: (r) => (
                <div>
                  <div className="font-medium text-base-content">{r.name}</div>
                  <div className="text-xs text-base-content/70">
                    /r/{r.slug} · {r.code}
                  </div>
                </div>
              ),
            },
            {
              key: 'branches',
              header: 'Branches',
              render: (r) => (
                <span className="text-xs tabular-nums">
                  {r._count.branches}
                </span>
              ),
            },
            {
              key: 'locale',
              header: 'Currency / TZ',
              render: (r) => (
                <span className="text-xs text-base-content/70">
                  {r.currency} · {r.timezone}
                </span>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (r) => <Badge tone={statusTone(r.status)}>{r.status}</Badge>,
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (r) => (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setSelectedRestaurantId(r.id)}
                  >
                    Select
                  </Button>
                  {r.status !== 'ACTIVE' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        statusMutation.mutate({ id: r.id, status: 'ACTIVE' })
                      }
                    >
                      Activate
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        statusMutation.mutate({ id: r.id, status: 'SUSPENDED' })
                      }
                    >
                      Suspend
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
          renderMobileCard={(r) => (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-base-content">{r.name}</div>
                  <div className="text-xs text-base-content/70">
                    /r/{r.slug} · {r.code}
                  </div>
                </div>
                <Badge tone={statusTone(r.status)}>{r.status}</Badge>
              </div>
              <div className="flex items-center justify-between text-xs text-base-content/70">
                <span>{r._count.branches} branch(es)</span>
                <span>
                  {r.currency} · {r.timezone}
                </span>
              </div>
              <div className="flex gap-2 pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  className="flex-1"
                  onClick={() => setSelectedRestaurantId(r.id)}
                >
                  Select Scope
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    statusMutation.mutate({
                      id: r.id,
                      status: r.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                    })
                  }
                >
                  {r.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                </Button>
              </div>
            </div>
          )}
        />
      )}

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Independent Restaurant"
        description="Provision a new tenant restaurant with independent data boundaries."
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
            label="Restaurant Name"
            placeholder="Prabhu Egg Center"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            required
          />
          <TextField
            label="Public URL Slug"
            placeholder="prabhu-egg-center"
            hint="Used for Customer PWA route (/r/:slug)"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            required
          />
          <TextField
            label="Short Code"
            placeholder="PRABHU"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              required
            />
            <TextField
              label="Timezone"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Create Restaurant
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
