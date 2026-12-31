import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  type ExpenseCategoryCode,
  type PaymentMethodCode,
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

interface ExpenseRow {
  id: string;
  category: ExpenseCategoryCode;
  expenseDate: string;
  amount: string;
  paymentMethod: PaymentMethodCode;
  vendorName: string | null;
  notes: string | null;
  receiptImageData: string | null;
}

export const ExpensesPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ExpenseCategoryCode>('VEGETABLES');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>('CASH');
  const [vendorName, setVendorName] = useState('');
  const [notes, setNotes] = useState('');
  const [receiptImageData, setReceiptImageData] = useState<string | undefined>(undefined);
  const [formErr, setFormErr] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'expenses'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<ExpenseRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/expenses?page=1&limit=50`
      ),
  });

  const mutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/expenses`,
        {
          body: {
            category,
            expenseDate,
            amount: Number(amount),
            paymentMethod,
            ...(vendorName.trim() ? { vendorName: vendorName.trim() } : {}),
            ...(notes.trim() ? { notes: notes.trim() } : {}),
            ...(receiptImageData ? { receiptImageData } : {}),
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      setOpen(false);
      setAmount('');
      setVendorName('');
      setNotes('');
      setReceiptImageData(undefined);
      setFormErr(null);
    },
    onError: (err) => {
      setFormErr(err instanceof Error ? err.message : 'Failed to save expense');
    },
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setReceiptImageData(undefined);
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFormErr('Receipt image must be PNG, JPEG, or WebP');
      return;
    }
    if (file.size > 1_000_000) {
      setFormErr('Receipt image must be under 1 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setReceiptImageData(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch"
        description="Choose a branch to view or record operating expenses."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Expenses"
        subtitle="Track branch expenses across all 12 operational categories with optional receipt images."
        actions={
          <Button
            icon={<Plus className="h-4 w-4" />}
            onClick={() => {
              setFormErr(null);
              setOpen(true);
            }}
          >
            Add Expense
          </Button>
        }
      />

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : !data || data.length === 0 ? (
        <EmptyState
          title="No expenses recorded"
          description="Record gas, electricity, rent, vegetables, packaging, repairs, or other branch expenses."
        />
      ) : (
        <ResponsiveDataView
          items={data}
          getKey={(e) => e.id}
          columns={[
            {
              key: 'date',
              header: 'Date',
              render: (e) => (
                <span className="font-mono text-xs tabular-nums">
                  {e.expenseDate.slice(0, 10)}
                </span>
              ),
            },
            {
              key: 'category',
              header: 'Category',
              render: (e) => <Badge tone="accent">{e.category}</Badge>,
            },
            {
              key: 'payment',
              header: 'Method',
              render: (e) => <Badge tone="neutral">{e.paymentMethod}</Badge>,
            },
            {
              key: 'vendor',
              header: 'Vendor / Notes',
              render: (e) => (
                <div className="text-xs">
                  <div className="font-medium text-ink">{e.vendorName ?? '—'}</div>
                  <div className="text-ink-muted">{e.notes ?? ''}</div>
                </div>
              ),
            },
            {
              key: 'receipt',
              header: 'Receipt',
              render: (e) =>
                e.receiptImageData ? (
                  <a
                    href={e.receiptImageData}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    View Image
                  </a>
                ) : (
                  <span className="text-xs text-ink-muted">—</span>
                ),
            },
            {
              key: 'amount',
              header: 'Amount',
              render: (e) => (
                <span className="font-mono text-sm font-semibold tabular-nums">
                  ₹{e.amount}
                </span>
              ),
            },
          ]}
          renderMobileCard={(e) => (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-ink-muted">
                  {e.expenseDate.slice(0, 10)}
                </span>
                <span className="font-mono text-sm font-semibold text-ink tabular-nums">
                  ₹{e.amount}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="accent">{e.category}</Badge>
                <Badge tone="neutral">{e.paymentMethod}</Badge>
              </div>
              {e.notes ? <p className="text-xs text-ink-muted">{e.notes}</p> : null}
            </div>
          )}
        />
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Record Branch Expense"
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
            <SelectField
              label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategoryCode)}
            >
              {EXPENSE_CATEGORIES.map((c) => (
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Expense Date"
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              required
            />
            <TextField
              label="Amount (₹)"
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>

          <TextField
            label="Vendor / Payee"
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
          />

          <TextField
            label="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-ink">
              Receipt Image (PNG/JPEG/WebP, max 1 MB)
            </label>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="text-xs text-ink-muted"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              Save Expense
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
