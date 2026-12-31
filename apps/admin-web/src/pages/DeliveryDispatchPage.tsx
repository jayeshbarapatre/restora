import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DELIVERY_PARTNER_CODES,
  type BranchOrderDetail,
  type DeliveryPartnerCode,
} from '@restora/shared-types';
import {
  AlertBanner,
  Badge,
  Button,
  Dialog,
  EmptyState,
  PageHeader,
  SelectField,
  SkeletonBlock,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

export const DeliveryDispatchPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId, can } = useAuth();
  const queryClient = useQueryClient();

  const [dispatchOrder, setDispatchOrder] = useState<BranchOrderDetail | null>(null);
  const [partner, setPartner] = useState<DeliveryPartnerCode>('PORTER');
  const [bookingRef, setBookingRef] = useState('');
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const basePath = `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}`;

  const ordersQuery = useQuery({
    queryKey: ['delivery-dispatch-orders', selectedRestaurantId, selectedBranchId],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    refetchInterval: 10_000,
    queryFn: () =>
      apiClient.request<BranchOrderDetail[]>('GET', `${basePath}/orders`),
  });

  const dispatchMutation = useMutation({
    mutationFn: (vars: { orderId: string }) =>
      apiClient.request<BranchOrderDetail>(
        'POST',
        `${basePath}/orders/${vars.orderId}/dispatch`,
        {
          body: {
            deliveryPartner: partner,
            bookingReference: bookingRef.trim(),
            riderName: riderName.trim() || undefined,
            riderPhone: riderPhone.trim() || undefined,
            notes: notes.trim() || undefined,
          },
        }
      ),
    onSuccess: () => {
      setDispatchOrder(null);
      setBookingRef('');
      setRiderName('');
      setRiderPhone('');
      setNotes('');
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['delivery-dispatch-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['branch-orders'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save dispatch');
    },
  });

  const completeMutation = useMutation({
    mutationFn: (orderId: string) =>
      apiClient.request<BranchOrderDetail>(
        'PATCH',
        `${basePath}/orders/${orderId}/status`,
        { body: { toStatus: 'COMPLETED' } }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      void queryClient.invalidateQueries({ queryKey: ['delivery-dispatch-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['branch-orders'] });
    },
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch"
        description="Choose a branch to manage Ready and Dispatched deliveries."
      />
    );
  }

  const activeDeliveries = (ordersQuery.data ?? []).filter(
    (o) =>
      (o.status === 'READY' && o.orderType === 'DELIVERY') || o.status === 'DISPATCHED'
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Delivery Dispatch"
        subtitle="Manually book Porter, Rapido, or Uber for Ready orders and record booking references and rider details."
      />

      {errorMsg && <AlertBanner tone="error">{errorMsg}</AlertBanner>}

      {ordersQuery.isLoading ? (
        <SkeletonBlock rows={4} />
      ) : activeDeliveries.length === 0 ? (
        <EmptyState
          title="No orders awaiting dispatch"
          description="Delivery orders marked Ready in the Kitchen appear here. Complete pickup orders from Orders & UPI."
        />
      ) : (
        <div className="space-y-3">
          {activeDeliveries.map((order) => (
            <article
              key={order.id}
              className="card card-border border-base-300 bg-base-100 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-base-content">
                      #{order.orderNumber}
                    </span>
                    <Badge tone={order.status === 'READY' ? 'success' : 'neutral'}>
                      {order.status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm font-medium text-base-content">
                    {order.customerName} ({order.customerPhone}) · ₹{order.totalAmount}
                  </p>
                  {order.deliveryDispatch && (
                    <p className="mt-1 text-xs text-base-content/70">
                      Partner: <strong>{order.deliveryDispatch.deliveryPartner}</strong> ·
                      Booking Ref: <strong>{order.deliveryDispatch.bookingReference}</strong>
                      {order.deliveryDispatch.riderName
                        ? ` · Rider: ${order.deliveryDispatch.riderName}`
                        : ''}
                    </p>
                  )}
                </div>

                <div className="flex gap-2">
                  {order.status === 'READY' && can('delivery.assign_track') && (
                    <Button
                      size="sm"
                      onClick={() => setDispatchOrder(order)}
                    >
                      Record Dispatch (Porter / Rapido / Uber)
                    </Button>
                  )}
                  {order.status === 'DISPATCHED' && can('order.status:accept_dispatch') && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => completeMutation.mutate(order.id)}
                    >
                      Mark Completed
                    </Button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <Dialog
        open={Boolean(dispatchOrder)}
        onClose={() => setDispatchOrder(null)}
        title={`Dispatch Order #${dispatchOrder?.orderNumber ?? ''}`}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!dispatchOrder) return;
            dispatchMutation.mutate({ orderId: dispatchOrder.id });
          }}
        >
          <SelectField
            label="Delivery Partner (Manual Booking)"
            value={partner}
            onChange={(e) => setPartner(e.target.value as DeliveryPartnerCode)}
          >
            {DELIVERY_PARTNER_CODES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Booking Reference / Trip ID *"
            required
            value={bookingRef}
            onChange={(e) => setBookingRef(e.target.value)}
            placeholder="e.g. PORTER-892341"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Rider Name"
              value={riderName}
              onChange={(e) => setRiderName(e.target.value)}
            />
            <TextField
              label="Rider Phone"
              value={riderPhone}
              onChange={(e) => setRiderPhone(e.target.value)}
            />
          </div>
          <TextField
            label="Dispatch Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setDispatchOrder(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={dispatchMutation.isPending}>
              Confirm Dispatch
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
