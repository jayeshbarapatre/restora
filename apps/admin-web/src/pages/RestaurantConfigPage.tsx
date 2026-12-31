import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  SelectField,
  SkeletonBlock,
  statusTone,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

interface RestaurantDetail {
  id: string;
  name: string;
  slug: string;
  code: string;
  logoUrl: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  currency: string;
  timezone: string;
}

export const RestaurantConfigPage: React.FC = () => {
  const { me, selectedRestaurantId } = useAuth();
  const queryClient = useQueryClient();
  const isSuperAdmin = Boolean(me?.user.isSuperAdmin);

  const { data, isLoading, error } = useQuery({
    queryKey: ['restaurants', selectedRestaurantId, 'detail'],
    enabled: Boolean(selectedRestaurantId),
    queryFn: () =>
      apiClient.request<RestaurantDetail>(
        'GET',
        `/restaurants/${selectedRestaurantId}`
      ),
  });

  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [currency, setCurrency] = useState('INR');
  const [logoUrl, setLogoUrl] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'SUSPENDED' | 'ARCHIVED'>('ACTIVE');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (data) {
      setName(data.name);
      setTimezone(data.timezone);
      setCurrency(data.currency);
      setLogoUrl(data.logoUrl ?? '');
      setStatus(data.status);
    }
  }, [data]);

  const mutation = useMutation({
    mutationFn: () => {
      const endpoint = isSuperAdmin
        ? `/platform/restaurants/${selectedRestaurantId}`
        : `/restaurants/${selectedRestaurantId}`;
      return apiClient.request<RestaurantDetail>('PATCH', endpoint, {
        body: {
          name,
          timezone,
          currency,
          logoUrl: logoUrl.trim() ? logoUrl.trim() : null,
          ...(isSuperAdmin ? { status } : {}),
        },
      });
    },
    onSuccess: () => {
      setErrMsg(null);
      setSavedMsg('Restaurant configuration saved and logged.');
      queryClient.invalidateQueries({ queryKey: ['restaurants', selectedRestaurantId] });
      queryClient.invalidateQueries({ queryKey: ['platform'] });
    },
    onError: (err) => {
      setSavedMsg(null);
      setErrMsg(err instanceof Error ? err.message : 'Failed to update configuration');
    },
  });

  if (!selectedRestaurantId) {
    return (
      <EmptyState
        title="No restaurant selected"
        description="Choose a restaurant in the header selector to configure its settings."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Restaurant Configuration"
        subtitle="Manage restaurant identity, locale, currency, and lifecycle settings."
        actions={data ? <Badge tone={statusTone(data.status)}>{data.status}</Badge> : undefined}
      />

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : data ? (
        <Card className="max-w-2xl">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              mutation.mutate();
            }}
            className="space-y-4"
          >
            {savedMsg ? <AlertBanner tone="success">{savedMsg}</AlertBanner> : null}
            {errMsg ? <AlertBanner tone="error">{errMsg}</AlertBanner> : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextField label="Slug (Immutable)" value={data.slug} disabled />
              <TextField label="Tenant Code (Immutable)" value={data.code} disabled />
            </div>

            <TextField
              label="Restaurant Display Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextField
                label="Currency (ISO 4217)"
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={3}
                required
              />
              <TextField
                label="Timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                required
              />
            </div>

            <TextField
              label="Logo URL (Optional)"
              placeholder="https://example.com/logo.png"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
            />

            {isSuperAdmin ? (
              <SelectField
                label="Restaurant Status"
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED')
                }
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="SUSPENDED">SUSPENDED</option>
                <option value="ARCHIVED">ARCHIVED</option>
              </SelectField>
            ) : null}

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                loading={mutation.isPending}
                icon={<Save className="h-4 w-4" />}
              >
                Save Configuration
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
};
