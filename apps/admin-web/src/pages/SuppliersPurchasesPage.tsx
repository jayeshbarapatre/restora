import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PAYMENT_METHODS, type PaymentMethodCode } from '@restora/shared-types';
import { IndianRupee, Plus } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  PageHeader,
  SelectField,
  SkeletonBlock,
  statusTone,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

interface SupplierRow {
  id: string;
  name: string;
  contactName: string | null;
  phone: string;
  gstNumber: string | null;
}

interface PurchaseRow {
  id: string;
  invoiceNumber: string;
  purchaseDate: string;
  totalAmount: string;
  paidAmount: string;
  outstandingAmount: string;
  paymentStatus: string;
  supplier: { name: string };
  items: Array<{
    id: string;
    quantity: string;
    unitPrice: string;
    lineTotal: string;
    inventoryItem: { name: string; unit: string };
  }>;
  payments: Array<{
    id: string;
    amount: string;
    paymentDate: string;
    paymentMethod: PaymentMethodCode;
  }>;
}

export const SuppliersPurchasesPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();
  const queryClient = useQueryClient();

  const [supOpen, setSupOpen] = useState(false);
  const [poOpen, setPoOpen] = useState(false);
  const [payTarget, setPayTarget] = useState<PurchaseRow | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);

  const [supForm, setSupForm] = useState({ name: '', contactName: '', phone: '', gstNumber: '' });
  const [poForm, setPoForm] = useState({
    supplierId: '',
    invoiceNumber: '',
    purchaseDate: new Date().toISOString().slice(0, 10),
    inventoryItemId: '',
    quantity: '',
    unitPrice: '',
    paidAmount: '0',
    paymentMethod: 'CASH' as PaymentMethodCode,
  });
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethodCode>('UPI');

  const { data: suppliers } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'suppliers'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<SupplierRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/suppliers`
      ),
  });

  const { data: purchases, isLoading, error } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'purchases'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<PurchaseRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/purchases`
      ),
  });

  const { data: invPayload } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'inventory'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId && poOpen),
    queryFn: () =>
      apiClient.request<{ items: Array<{ id: string; name: string; unit: string }> }>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/inventory`
      ),
  });

  const supMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/suppliers`,
        {
          body: {
            name: supForm.name,
            phone: supForm.phone,
            ...(supForm.contactName.trim() ? { contactName: supForm.contactName.trim() } : {}),
            ...(supForm.gstNumber.trim() ? { gstNumber: supForm.gstNumber.trim() } : {}),
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      setSupOpen(false);
      setFormErr(null);
    },
    onError: (err) => setFormErr(err instanceof Error ? err.message : 'Failed to add supplier'),
  });

  const poMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/purchases`,
        {
          body: {
            supplierId: poForm.supplierId,
            invoiceNumber: poForm.invoiceNumber,
            purchaseDate: poForm.purchaseDate,
            paidAmount: Number(poForm.paidAmount || 0),
            paymentMethod: poForm.paymentMethod,
            items: [
              {
                inventoryItemId: poForm.inventoryItemId,
                quantity: Number(poForm.quantity),
                unitPrice: Number(poForm.unitPrice),
              },
            ],
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      setPoOpen(false);
      setFormErr(null);
    },
    onError: (err) => setFormErr(err instanceof Error ? err.message : 'Purchase failed'),
  });

  const payMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/purchases/${payTarget!.id}/payments`,
        {
          body: {
            amount: Number(payAmount),
            paymentDate: new Date().toISOString().slice(0, 10),
            paymentMethod: payMethod,
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      setPayTarget(null);
      setFormErr(null);
    },
    onError: (err) => setFormErr(err instanceof Error ? err.message : 'Payment failed'),
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch"
        description="Choose a branch to manage suppliers and purchase invoices."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Suppliers & Purchases"
        subtitle="Record supplier invoices with automatic inventory stock & average cost updates."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setFormErr(null);
                setSupOpen(true);
              }}
            >
              Add Supplier
            </Button>
            <Button
              size="sm"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setFormErr(null);
                setPoOpen(true);
              }}
            >
              Record Purchase
            </Button>
          </div>
        }
      />

      {suppliers && suppliers.length > 0 ? (
        <Card>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-base-content/70">
            Active Branch Suppliers ({suppliers.length})
          </h2>
          <div className="flex flex-wrap gap-2">
            {suppliers.map((s) => (
              <Badge key={s.id} tone="neutral">
                {s.name} · {s.phone}
              </Badge>
            ))}
          </div>
        </Card>
      ) : null}

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : !purchases || purchases.length === 0 ? (
        <EmptyState
          title="No purchase invoices yet"
          description="Add a supplier and record a purchase invoice to automatically replenish stock."
        />
      ) : (
        <div className="space-y-3">
          {purchases.map((po) => (
            <Card key={po.id} className="space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-base-content">
                      #{po.invoiceNumber}
                    </span>
                    <Badge tone={statusTone(po.paymentStatus)}>
                      {po.paymentStatus}
                    </Badge>
                  </div>
                  <div className="text-xs text-base-content/70">
                    {po.supplier.name} · {po.purchaseDate.slice(0, 10)}
                  </div>
                </div>
                <div className="text-right text-xs tabular-nums">
                  <div className="font-semibold text-base-content">Total: ₹{po.totalAmount}</div>
                  <div className="text-base-content/70">
                    Paid ₹{po.paidAmount} · Due ₹{po.outstandingAmount}
                  </div>
                </div>
              </div>

              <div className="text-xs text-base-content/70">
                {po.items.map((it) => (
                  <span key={it.id} className="mr-3">
                    {it.inventoryItem.name}: {it.quantity} {it.inventoryItem.unit} @ ₹{it.unitPrice}
                  </span>
                ))}
              </div>

              {Number(po.outstandingAmount) > 0 ? (
                <div className="pt-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<IndianRupee className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setFormErr(null);
                      setPayTarget(po);
                      setPayAmount(po.outstandingAmount);
                    }}
                  >
                    Pay Balance
                  </Button>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      <Dialog open={supOpen} onClose={() => setSupOpen(false)} title="Add Supplier">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            supMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <TextField
            label="Supplier Name"
            value={supForm.name}
            onChange={(e) => setSupForm((s) => ({ ...s, name: e.target.value }))}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Phone"
              value={supForm.phone}
              onChange={(e) => setSupForm((s) => ({ ...s, phone: e.target.value }))}
              required
            />
            <TextField
              label="Contact Person"
              value={supForm.contactName}
              onChange={(e) =>
                setSupForm((s) => ({ ...s, contactName: e.target.value }))
              }
            />
          </div>
          <TextField
            label="GST Number (Optional)"
            value={supForm.gstNumber}
            onChange={(e) => setSupForm((s) => ({ ...s, gstNumber: e.target.value }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setSupOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={supMutation.isPending}>
              Save Supplier
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={poOpen} onClose={() => setPoOpen(false)} title="Record Purchase Invoice">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            poMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <SelectField
            label="Supplier"
            value={poForm.supplierId}
            onChange={(e) => setPoForm((s) => ({ ...s, supplierId: e.target.value }))}
            required
          >
            <option value="">Select supplier...</option>
            {suppliers?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Invoice Number"
              value={poForm.invoiceNumber}
              onChange={(e) =>
                setPoForm((s) => ({ ...s, invoiceNumber: e.target.value }))
              }
              required
            />
            <TextField
              label="Purchase Date"
              type="date"
              value={poForm.purchaseDate}
              onChange={(e) =>
                setPoForm((s) => ({ ...s, purchaseDate: e.target.value }))
              }
              required
            />
          </div>
          <SelectField
            label="Inventory Item"
            value={poForm.inventoryItemId}
            onChange={(e) =>
              setPoForm((s) => ({ ...s, inventoryItemId: e.target.value }))
            }
            required
          >
            <option value="">Select item...</option>
            {invPayload?.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.unit})
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <TextField
              label="Quantity"
              type="number"
              step="0.001"
              value={poForm.quantity}
              onChange={(e) => setPoForm((s) => ({ ...s, quantity: e.target.value }))}
              required
            />
            <TextField
              label="Unit Price (₹)"
              type="number"
              step="0.01"
              value={poForm.unitPrice}
              onChange={(e) => setPoForm((s) => ({ ...s, unitPrice: e.target.value }))}
              required
            />
            <TextField
              label="Paid Now (₹)"
              type="number"
              step="0.01"
              value={poForm.paidAmount}
              onChange={(e) => setPoForm((s) => ({ ...s, paidAmount: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPoOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={poMutation.isPending}>
              Save Purchase
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Supplier Payment: #${payTarget?.invoiceNumber ?? ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            payMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <TextField
            label="Payment Amount (₹)"
            type="number"
            step="0.01"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
            required
          />
          <SelectField
            label="Method"
            value={payMethod}
            onChange={(e) => setPayMethod(e.target.value as PaymentMethodCode)}
          >
            {PAYMENT_METHODS.map((pm) => (
              <option key={pm} value={pm}>
                {pm}
              </option>
            ))}
          </SelectField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPayTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={payMutation.isPending}>
              Record Payment
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
