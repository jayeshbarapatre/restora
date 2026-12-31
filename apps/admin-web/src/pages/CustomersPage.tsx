import React, { useDeferredValue, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BranchCustomerDto, BranchCustomerList } from '@restora/shared-types';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  ResponsiveDataView,
  SkeletonBlock,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

const PAGE_SIZE = 25;

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString() : '—';

const Addresses: React.FC<{ customer: BranchCustomerDto }> = ({ customer }) =>
  customer.addresses.length === 0 ? (
    <span className="text-xs text-base-content/70">No saved address</span>
  ) : (
    <ul className="space-y-1 text-xs text-base-content/70">
      {customer.addresses.map((a) => (
        <li key={a.id}>
          {a.addressLine}
          {a.landmark ? ` (${a.landmark})` : ''}
        </li>
      ))}
    </ul>
  );

export const CustomersPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDeferredValue(search.trim());

  useEffect(() => {
    setSearch('');
    setPage(1);
  }, [selectedBranchId]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'customers', term, page],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<BranchCustomerList>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/customers?page=${page}&limit=${PAGE_SIZE}${
          term ? `&search=${encodeURIComponent(term)}` : ''
        }`
      ),
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Customers"
        subtitle="Customers who ordered from the selected branch. Other branches keep their own separate lists."
        actions={data ? <Badge tone="accent">{data.total} total</Badge> : undefined}
      />

      <Card>
        <TextField
          label="Search customers"
          placeholder="Search by name or phone..."
          maxLength={120}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </Card>

      {!selectedRestaurantId || !selectedBranchId ? (
        <EmptyState
          title="Select a branch"
          description="Select an authorized branch in the top bar to see its customers."
        />
      ) : isLoading ? (
        <SkeletonBlock rows={5} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title={term ? 'No customers matched' : 'No customers yet'}
          description={
            term
              ? 'Try a different name or phone number.'
              : 'Customers appear here after their first online order at this branch.'
          }
        />
      ) : (
        <>
          <ResponsiveDataView
            items={data.items}
            getKey={(c) => c.id}
            columns={[
              {
                key: 'name',
                header: 'Customer',
                render: (c) => (
                  <div>
                    <div className="font-medium">{c.fullName}</div>
                    <div className="text-xs text-base-content/70 tabular-nums">{c.phone}</div>
                  </div>
                ),
              },
              {
                key: 'addresses',
                header: 'Addresses',
                render: (c) => <Addresses customer={c} />,
              },
              {
                key: 'orders',
                header: 'Orders',
                render: (c) => <span className="tabular-nums">{c.ordersCount}</span>,
              },
              {
                key: 'last',
                header: 'Last Order',
                render: (c) => (
                  <span className="text-xs tabular-nums">{formatDate(c.lastOrderAt)}</span>
                ),
              },
            ]}
            renderMobileCard={(c) => (
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium">{c.fullName}</div>
                    <div className="text-xs text-base-content/70 tabular-nums">{c.phone}</div>
                  </div>
                  <Badge>{c.ordersCount} {c.ordersCount === 1 ? 'order' : 'orders'}</Badge>
                </div>
                <Addresses customer={c} />
                <div className="text-xs text-base-content/70">
                  Last order: {formatDate(c.lastOrderAt)}
                </div>
              </div>
            )}
          />
          {data.totalPages > 1 ? (
            <div className="flex items-center justify-end gap-3">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <span className="text-xs tabular-nums">
                Page {data.page} of {data.totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= data.totalPages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};
