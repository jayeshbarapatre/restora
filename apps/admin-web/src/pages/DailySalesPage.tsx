import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PAYMENT_METHODS,
  SALES_CHANNELS,
  type PaymentMethodCode,
  type SalesChannel,
} from '@restora/shared-types';
import { Plus } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Dialog,
  EmptyState,
  PageHeader,
  ResponsiveDataView,
  SelectField,
  SkeletonBlock,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

interface ManualSaleRow {
  id: string;
  saleDate: string;
  channel: SalesChannel;
  paymentMethod: PaymentMethodCode;
  grossAmount: string;
  discountAmount: string;
  refundAmount: string;
  netAmount: string;
  orderCount: number;
  notes: string | null;
}

export const DailySalesPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [saleDate, setSaleDate] = useState(new Date().toISOString().slice(0, 10));
  const [channel, setChannel] = useState<SalesChannel>('DINE_IN');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>('CASH');
  const [grossAmount, setGrossAmount] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [refundAmount, setRefundAmount] = useState('0');
  const [orderCount, setOrderCount] = useState('1');
  const [notes, setNotes] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'sales'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<ManualSaleRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/sales?page=1&limit=50`
      ),
  });

  const mutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/sales`,
        {
          body: {
            saleDate,
            channel,
            paymentMethod,
            grossAmount: Number(grossAmount),
            discountAmount: Number(discountAmount || 0),
            refundAmount: Number(refundAmount || 0),
            orderCount: Number(orderCount || 1),
            ...(notes.trim() ? { notes: notes.trim() } : {}),
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      setOpen(false);
      setGrossAmount('');
      setNotes('');
      setFormErr(null);
    },
    onError: (err) => {
      setFormErr(err instanceof Error ? err.message : 'Failed to record sale');
    },
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch"
        description="Choose a restaurant and branch to record or view daily sales."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Daily Sales"
        subtitle="Record counter sales only. Completed and paid online orders are added to revenue automatically."
        actions={
          <Button
            icon={<Plus className="h-4 w-4" />}
            onClick={() => {
              setFormErr(null);
              setOpen(true);
            }}
          >
            Record Sale
          </Button>
        }
      />

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : !data || data.length === 0 ? (
        <EmptyState
          title="No manual sales recorded"
          description="Record dine-in, takeaway, or delivery sales with cash, UPI, card, or other payment methods."
        />
      ) : (
        <ResponsiveDataView
          items={data}
          getKey={(s) => s.id}
          columns={[
            {
              key: 'date',
              header: 'Date',
              render: (s) => (
                <span className="text-xs tabular-nums">
                  {s.saleDate.slice(0, 10)}
                </span>
              ),
            },
            {
              key: 'channel',
              header: 'Channel',
              render: (s) => <Badge tone="accent">{s.channel}</Badge>,
            },
            {
              key: 'payment',
              header: 'Payment Method',
              render: (s) => <Badge tone="neutral">{s.paymentMethod}</Badge>,
            },
            {
              key: 'orders',
              header: 'Orders',
              render: (s) => <span className="text-xs">{s.orderCount}</span>,
            },
            {
              key: 'net',
              header: 'Net Sales',
              render: (s) => (
                <div className="text-right text-xs tabular-nums">
                  <div className="font-semibold text-base-content">₹{s.netAmount}</div>
                  <div className="text-base-content/70">
                    Gross ₹{s.grossAmount} · Disc ₹{s.discountAmount} · Ref ₹{s.refundAmount}
                  </div>
                </div>
              ),
            },
          ]}
          renderMobileCard={(s) => (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-base-content/70">
                  {s.saleDate.slice(0, 10)}
                </span>
                <span className="text-sm font-semibold text-base-content tabular-nums">
                  ₹{s.netAmount}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="accent">{s.channel}</Badge>
                <Badge tone="neutral">{s.paymentMethod}</Badge>
                <span className="text-xs text-base-content/70">{s.orderCount} orders</span>
              </div>
            </div>
          )}
        />
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Manual Daily Sale Entry"
        description="Channel and payment method are tracked independently."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Sale Date"
              type="date"
              value={saleDate}
              onChange={(e) => setSaleDate(e.target.value)}
              required
            />
            <TextField
              label="Order Count"
              type="number"
              min="1"
              value={orderCount}
              onChange={(e) => setOrderCount(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField
              label="Sales Channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value as SalesChannel)}
            >
              {SALES_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Payment Method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethodCode)}
            >
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </SelectField>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <TextField
              label="Gross Amount (₹)"
              type="number"
              step="0.01"
              min="0"
              value={grossAmount}
              onChange={(e) => setGrossAmount(e.target.value)}
              required
            />
            <TextField
              label="Discount (₹)"
              type="number"
              step="0.01"
              min="0"
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
            />
            <TextField
              label="Refund (₹)"
              type="number"
              step="0.01"
              min="0"
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
            />
          </div>

          <TextField
            label="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              Save Sale
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
