import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BranchOrderDetail, OrderStatus } from '@restora/shared-types';
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  PageHeader,
  SkeletonBlock,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

export const KitchenPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId, can } = useAuth();
  const queryClient = useQueryClient();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const basePath = `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}`;

  const kitchenQuery = useQuery({
    queryKey: ['kitchen-orders', selectedRestaurantId, selectedBranchId],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    refetchInterval: 8000,
    queryFn: () =>
      apiClient.request<BranchOrderDetail[]>('GET', `${basePath}/kitchen/orders`),
  });

  const progressMutation = useMutation({
    mutationFn: (vars: { orderId: string; toStatus: OrderStatus }) =>
      apiClient.request<BranchOrderDetail>(
        'PATCH',
        `${basePath}/orders/${vars.orderId}/status`,
        { body: { toStatus: vars.toStatus } }
      ),
    onSuccess: () => {
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['kitchen-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['branch-orders'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update kitchen status');
    },
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch"
        description="Kitchen tickets are strictly scoped to your assigned branch."
      />
    );
  }

  const orders = kitchenQuery.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Kitchen Display Queue"
        subtitle="Own-branch live preparation queue showing items, quantities, special instructions, and scheduled times."
      />

      {errorMsg && <AlertBanner tone="error">{errorMsg}</AlertBanner>}

      {kitchenQuery.isLoading ? (
        <SkeletonBlock rows={4} />
      ) : orders.length === 0 ? (
        <EmptyState
          title="Kitchen queue is clear"
          description="New and active preparation orders for this branch will appear automatically."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {orders.map((order) => (
            <article
              key={order.id}
              className="card justify-between card-border border-base-300 bg-base-100 p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2 border-b border-base-300 pb-3">
                  <div>
                    <span className="text-base font-extrabold text-base-content">
                      #{order.orderNumber}
                    </span>
                    <p className="text-xs text-base-content/70">
                      {order.orderType} · {order.customerName}
                    </p>
                  </div>
                  <Badge
                    tone={
                      order.status === 'READY'
                        ? 'success'
                        : order.status === 'PREPARING'
                        ? 'warning'
                        : 'neutral'
                    }
                  >
                    {order.status}
                  </Badge>
                </div>

                {order.isAdvanceOrder && order.scheduledFor && (
                  <div className="badge badge-warning badge-sm mt-2 h-auto py-1 font-semibold">
                    Scheduled: {new Date(order.scheduledFor).toLocaleString()}
                  </div>
                )}

                <ul className="mt-3 space-y-1.5">
                  {order.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between text-sm font-medium text-base-content"
                    >
                      <span>
                        <strong className="tabular-nums text-base-content">
                          {item.quantity}×
                        </strong>{' '}
                        {item.itemNameSnapshot}
                      </span>
                    </li>
                  ))}
                </ul>

                {order.specialInstructions && (
                  <div className="alert alert-warning mt-3 px-3 py-2 text-xs font-semibold">
                    Instructions: {order.specialInstructions}
                  </div>
                )}
              </div>

              <div className="mt-4 flex gap-2 border-t border-base-300 pt-3">
                {order.status === 'NEW' && can('order.status:accept_dispatch') && (
                  <Button
                    className="w-full"
                    disabled={progressMutation.isPending}
                    onClick={() =>
                      progressMutation.mutate({ orderId: order.id, toStatus: 'ACCEPTED' })
                    }
                  >
                    Accept Ticket
                  </Button>
                )}
                {order.status === 'ACCEPTED' && (
                  <Button
                    className="w-full"
                    disabled={progressMutation.isPending}
                    onClick={() =>
                      progressMutation.mutate({ orderId: order.id, toStatus: 'PREPARING' })
                    }
                  >
                    Start Preparing
                  </Button>
                )}
                {order.status === 'PREPARING' && (
                  <Button
                    className="w-full"
                    disabled={progressMutation.isPending}
                    onClick={() =>
                      progressMutation.mutate({ orderId: order.id, toStatus: 'READY' })
                    }
                  >
                    Mark Ready
                  </Button>
                )}
                {order.status === 'READY' && (
                  <span className="badge badge-success w-full font-semibold">
                    Ready for Dispatch / Pickup
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
