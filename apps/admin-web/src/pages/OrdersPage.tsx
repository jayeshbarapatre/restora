import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdvanceOrderReminderDto,
  BranchOrderDetail,
  OrderCorrectionType,
  OrderStatus,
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

const STATUS_TONE: Record<OrderStatus, 'neutral' | 'warning' | 'success' | 'danger'> = {
  NEW: 'warning',
  ACCEPTED: 'neutral',
  PREPARING: 'warning',
  READY: 'success',
  DISPATCHED: 'neutral',
  COMPLETED: 'success',
};

export const OrdersPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId, can } = useAuth();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [advanceOnly, setAdvanceOnly] = useState<boolean>(false);

  const [verifyOrder, setVerifyOrder] = useState<BranchOrderDetail | null>(null);
  const [verifyUtr, setVerifyUtr] = useState('');
  const [verifyReason, setVerifyReason] = useState('');

  const [correctionOrder, setCorrectionOrder] = useState<BranchOrderDetail | null>(null);
  const [correctionType, setCorrectionType] = useState<OrderCorrectionType>('REFUND');
  const [correctionAmount, setCorrectionAmount] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const basePath = `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}`;

  // Dashboard counts and financial reports depend on orders
  const invalidateDashboard = () =>
    void queryClient.invalidateQueries({
      queryKey: ['branches', selectedRestaurantId, selectedBranchId],
    });

  const ordersQuery = useQuery({
    queryKey: ['branch-orders', selectedRestaurantId, selectedBranchId, statusFilter, advanceOnly],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    refetchInterval: 10_000,
    queryFn: () => {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (advanceOnly) params.set('isAdvanceOrder', 'true');
      return apiClient.request<BranchOrderDetail[]>(
        'GET',
        `${basePath}/orders?${params.toString()}`
      );
    },
  });

  const remindersQuery = useQuery({
    queryKey: ['advance-order-reminders', selectedRestaurantId, selectedBranchId],
    enabled: Boolean(selectedRestaurantId && selectedBranchId && can('order.advance:manage')),
    queryFn: () =>
      apiClient.request<AdvanceOrderReminderDto[]>(
        'GET',
        `${basePath}/advance-orders/reminders`
      ),
  });

  const processRemindersMutation = useMutation({
    mutationFn: () =>
      apiClient.request<{ processedCount: number }>(
        'POST',
        `${basePath}/advance-orders/process-reminders`,
        { body: {} }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['advance-order-reminders'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (vars: { orderId: string; toStatus: OrderStatus }) =>
      apiClient.request<BranchOrderDetail>(
        'PATCH',
        `${basePath}/orders/${vars.orderId}/status`,
        { body: { toStatus: vars.toStatus } }
      ),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['branch-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['kitchen-orders'] });
      invalidateDashboard();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Unable to update order status');
    },
  });

  const verifyMutation = useMutation({
    mutationFn: (vars: {
      orderId: string;
      decision: 'VERIFIED' | 'REJECTED';
      utrNumber?: string;
      reason?: string;
    }) =>
      apiClient.request<BranchOrderDetail>(
        'POST',
        `${basePath}/orders/${vars.orderId}/payment-verify`,
        {
          body: {
            decision: vars.decision,
            utrNumber: vars.utrNumber || undefined,
            reason: vars.reason || undefined,
          },
        }
      ),
    onSuccess: () => {
      setVerifyOrder(null);
      setVerifyUtr('');
      setVerifyReason('');
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['branch-orders'] });
      invalidateDashboard();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Payment verification failed');
    },
  });

  const correctionMutation = useMutation({
    mutationFn: (vars: {
      orderId: string;
      correctionType: OrderCorrectionType;
      amount: number;
      reason: string;
    }) =>
      apiClient.request(
        'POST',
        `${basePath}/orders/${vars.orderId}/corrections`,
        {
          body: {
            correctionType: vars.correctionType,
            amount: vars.amount,
            reason: vars.reason,
          },
        }
      ),
    onSuccess: () => {
      setCorrectionOrder(null);
      setCorrectionAmount('');
      setCorrectionReason('');
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['branch-orders'] });
      invalidateDashboard();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Correction failed');
    },
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a restaurant and branch"
        description="Choose a branch in the top bar to view and manage live orders."
      />
    );
  }

  const orders = ordersQuery.data ?? [];
  const pendingReminders = (remindersQuery.data ?? []).filter((r) => r.status === 'PENDING');

  return (
    <div className="space-y-5">
      <PageHeader
        title="Branch Orders & UPI Verification"
        subtitle="Manage incoming online orders, verify UPI receipts manually, and track advance order reminders."
        actions={
          can('order.advance:manage') && pendingReminders.length > 0 ? (
            <Button
              variant="secondary"
              onClick={() => processRemindersMutation.mutate()}
              disabled={processRemindersMutation.isPending}
            >
              Check Due Reminders ({pendingReminders.length})
            </Button>
          ) : null
        }
      />

      {actionError && <AlertBanner tone="error">{actionError}</AlertBanner>}

      <div className="flex flex-wrap items-center gap-3 rounded-box border border-base-300 bg-base-100 p-3.5">
        <SelectField
          label="Status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="ALL">All Statuses</option>
          <option value="NEW">New</option>
          <option value="ACCEPTED">Accepted</option>
          <option value="PREPARING">Preparing</option>
          <option value="READY">Ready</option>
          <option value="DISPATCHED">Dispatched</option>
          <option value="COMPLETED">Completed</option>
        </SelectField>
        <label className="mt-5 flex items-center gap-2 text-sm font-medium text-base-content">
          <input
            type="checkbox"
            checked={advanceOnly}
            onChange={(e) => setAdvanceOnly(e.target.checked)}
            className="checkbox checkbox-primary checkbox-sm"
          />
          Advance Orders Only
        </label>
      </div>

      {ordersQuery.isLoading ? (
        <SkeletonBlock rows={5} />
      ) : orders.length === 0 ? (
        <EmptyState
          title="No orders found"
          description="Incoming customer orders for this branch will appear here."
        />
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <article
              key={order.id}
              className="card card-border border-base-300 bg-base-100 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-base-content">
                      #{order.orderNumber}
                    </span>
                    <Badge tone={STATUS_TONE[order.status]}>{order.status}</Badge>
                    <Badge
                      tone={
                        order.paymentStatus === 'VERIFIED'
                          ? 'success'
                          : order.paymentStatus === 'CUSTOMER_CLAIMED'
                          ? 'warning'
                          : order.paymentStatus === 'FAILED'
                          ? 'danger'
                          : 'neutral'
                      }
                    >
                      UPI: {order.paymentStatus}
                    </Badge>
                    {order.isAdvanceOrder && (
                      <Badge tone="warning">
                        Advance:{' '}
                        {order.scheduledFor
                          ? new Date(order.scheduledFor).toLocaleString()
                          : 'Scheduled'}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-medium text-base-content">
                    {order.customerName} ({order.customerPhone}) · {order.orderType}
                  </p>
                  {order.latestPayment?.utrNumber && (
                    <p className="mt-0.5 text-xs text-base-content/70">
                      Claimed UTR: {order.latestPayment.utrNumber}
                    </p>
                  )}
                </div>

                <div className="text-right">
                  <p className="tabular-nums text-lg font-bold text-base-content">
                    ₹{order.totalAmount}
                  </p>
                  <p className="text-xs text-base-content/70">
                    Items ₹{order.subtotalAmount} + Delivery ₹{order.deliveryFeeAmount}
                  </p>
                </div>
              </div>

              <div className="mt-3 rounded-field bg-base-200 px-3 py-2 text-xs text-base-content">
                {order.items
                  .map((i) => `${i.quantity}× ${i.itemNameSnapshot}`)
                  .join(', ')}
                {order.specialInstructions && (
                  <p className="mt-1 font-semibold">
                    Note: {order.specialInstructions}
                  </p>
                )}
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {order.status === 'NEW' && can('order.status:accept_dispatch') && (
                  <Button
                    size="sm"
                    onClick={() =>
                      statusMutation.mutate({ orderId: order.id, toStatus: 'ACCEPTED' })
                    }
                  >
                    Accept Order
                  </Button>
                )}
                {order.status === 'READY' &&
                  order.orderType !== 'DELIVERY' &&
                  can('order.status:accept_dispatch') && (
                    <Button
                      size="sm"
                      loading={
                        statusMutation.isPending &&
                        statusMutation.variables?.orderId === order.id
                      }
                      onClick={() =>
                        statusMutation.mutate({ orderId: order.id, toStatus: 'COMPLETED' })
                      }
                    >
                      Mark Collected
                    </Button>
                  )}
                {order.status === 'DISPATCHED' && can('order.status:accept_dispatch') && (
                  <Button
                    size="sm"
                    onClick={() =>
                      statusMutation.mutate({ orderId: order.id, toStatus: 'COMPLETED' })
                    }
                  >
                    Mark Completed
                  </Button>
                )}
                {order.paymentStatus !== 'VERIFIED' && can('payment.upi:verify') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setVerifyOrder(order);
                      setVerifyUtr(order.latestPayment?.utrNumber ?? '');
                    }}
                  >
                    Verify UPI Payment
                  </Button>
                )}
                {can('order.correction:create_approve') && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setCorrectionOrder(order)}
                  >
                    Record Correction / Refund
                  </Button>
                )}
                <a
                  href={`https://wa.me/${order.customerPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                    `Hello ${order.customerName}, your order #${order.orderNumber} is currently ${order.status}.`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-success btn-sm"
                >
                  WhatsApp Customer
                </a>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Manual UPI Verification Dialog */}
      <Dialog
        open={Boolean(verifyOrder)}
        onClose={() => setVerifyOrder(null)}
        title={`Verify UPI Payment — #${verifyOrder?.orderNumber ?? ''}`}
      >
        <div className="space-y-4">
          <p className="text-xs text-base-content/70">
            Verify incoming UPI credit of <strong>₹{verifyOrder?.totalAmount}</strong> in your
            branch bank/UPI app before marking as paid.
          </p>
          <TextField
            label="UTR / Bank Reference"
            value={verifyUtr}
            onChange={(e) => setVerifyUtr(e.target.value)}
            placeholder="e.g. UTR412345678901"
          />
          <TextField
            label="Rejection Reason (only if rejecting)"
            value={verifyReason}
            onChange={(e) => setVerifyReason(e.target.value)}
            placeholder="e.g. Payment not received in branch account"
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="danger"
              disabled={verifyMutation.isPending}
              onClick={() =>
                verifyOrder &&
                verifyMutation.mutate({
                  orderId: verifyOrder.id,
                  decision: 'REJECTED',
                  utrNumber: verifyUtr,
                  reason: verifyReason || 'Payment not received',
                })
              }
            >
              Reject Payment
            </Button>
            <Button
              disabled={verifyMutation.isPending}
              onClick={() =>
                verifyOrder &&
                verifyMutation.mutate({
                  orderId: verifyOrder.id,
                  decision: 'VERIFIED',
                  utrNumber: verifyUtr,
                })
              }
            >
              Confirm Verified
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Auditable Order Correction / Refund Dialog */}
      <Dialog
        open={Boolean(correctionOrder)}
        onClose={() => setCorrectionOrder(null)}
        title={`Auditable Correction — #${correctionOrder?.orderNumber ?? ''}`}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!correctionOrder) return;
            correctionMutation.mutate({
              orderId: correctionOrder.id,
              correctionType,
              amount: Number(correctionAmount),
              reason: correctionReason,
            });
          }}
        >
          <SelectField
            label="Correction Type"
            value={correctionType}
            onChange={(e) => setCorrectionType(e.target.value as OrderCorrectionType)}
          >
            <option value="REFUND">Refund</option>
            <option value="PRICE_ADJUSTMENT">Price Adjustment</option>
            <option value="ITEM_ADJUSTMENT">Item Adjustment</option>
          </SelectField>
          <TextField
            label="Amount (₹)"
            type="number"
            step="0.01"
            required
            value={correctionAmount}
            onChange={(e) => setCorrectionAmount(e.target.value)}
          />
          <TextField
            label="Audit Reason"
            required
            minLength={5}
            value={correctionReason}
            onChange={(e) => setCorrectionReason(e.target.value)}
            placeholder="Mandatory audit trail explanation"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCorrectionOrder(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={correctionMutation.isPending}>
              Record Correction
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
