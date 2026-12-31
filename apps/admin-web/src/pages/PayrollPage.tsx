import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PAYMENT_METHODS, type PaymentMethodCode } from '@restora/shared-types';
import { CheckCircle2, IndianRupee, Plus } from 'lucide-react';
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

interface PayrollEntryRow {
  id: string;
  baseSalary: string;
  overtimePay: string;
  bonuses: string;
  advancesDeducted: string;
  deductions: string;
  netPay: string;
  paidAmount: string;
  outstandingAmount: string;
  status: string;
  staffProfile: {
    id: string;
    employeeCode: string;
    fullName: string;
    designation: string;
  };
  payments: Array<{
    id: string;
    amount: string;
    paymentDate: string;
    paymentMethod: PaymentMethodCode;
    isAdvance: boolean;
  }>;
}

interface PayrollRunRow {
  id: string;
  periodStart: string;
  periodEnd: string;
  status: 'DRAFT' | 'FINALIZED' | 'PAID';
  totalGross: string;
  totalNet: string;
  entries: PayrollEntryRow[];
}

export const PayrollPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [periodStart, setPeriodStart] = useState(new Date().toISOString().slice(0, 8) + '01');
  const [periodEnd, setPeriodEnd] = useState(new Date().toISOString().slice(0, 10));
  const [staffId, setStaffId] = useState('');
  const [baseSalary, setBaseSalary] = useState('');
  const [overtimePay, setOvertimePay] = useState('0');
  const [bonuses, setBonuses] = useState('0');
  const [advancesDeducted, setAdvancesDeducted] = useState('0');
  const [deductions, setDeductions] = useState('0');

  const [payTarget, setPayTarget] = useState<PayrollEntryRow | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payMethod, setPayMethod] = useState<PaymentMethodCode>('CASH');
  const [isAdvance, setIsAdvance] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const { data: runs, isLoading, error } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'payroll-runs'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<PayrollRunRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/payroll-runs`
      ),
  });

  const { data: staff } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'staff'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId && createOpen),
    queryFn: () =>
      apiClient.request<Array<{ id: string; fullName: string; baseSalaryRate: string }>>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/staff`
      ),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/payroll-runs`,
        {
          body: {
            periodStart,
            periodEnd,
            entries: [
              {
                staffProfileId: staffId,
                baseSalary: Number(baseSalary),
                overtimePay: Number(overtimePay || 0),
                bonuses: Number(bonuses || 0),
                advancesDeducted: Number(advancesDeducted || 0),
                deductions: Number(deductions || 0),
              },
            ],
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      setCreateOpen(false);
      setFormErr(null);
    },
    onError: (err) => setFormErr(err instanceof Error ? err.message : 'Failed to create payroll'),
  });

  const finalizeMutation = useMutation({
    mutationFn: (runId: string) =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/payroll-runs/${runId}/finalize`
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      }),
  });

  const payMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/payroll-entries/${payTarget!.id}/payments`,
        {
          body: {
            amount: Number(payAmount),
            paymentDate: payDate,
            paymentMethod: payMethod,
            isAdvance,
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
        description="Choose a branch to manage payroll runs and disbursements."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Payroll"
        subtitle="Fixed salary, overtime, bonuses, advances, deductions, and partial/full payments."
        actions={
          <Button
            icon={<Plus className="h-4 w-4" />}
            onClick={() => {
              setFormErr(null);
              setCreateOpen(true);
            }}
          >
            New Payroll Run
          </Button>
        }
      />

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : !runs || runs.length === 0 ? (
        <EmptyState
          title="No payroll runs yet"
          description="Create a payroll run for branch staff, finalize it, and record partial or full payouts."
        />
      ) : (
        <div className="space-y-4">
          {runs.map((run) => (
            <Card key={run.id} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-ink">
                      {run.periodStart.slice(0, 10)} → {run.periodEnd.slice(0, 10)}
                    </span>
                    <Badge tone={statusTone(run.status)}>{run.status}</Badge>
                  </div>
                  <div className="text-xs text-ink-muted tabular-nums">
                    Gross ₹{run.totalGross} · Net Payable ₹{run.totalNet}
                  </div>
                </div>
                {run.status === 'DRAFT' ? (
                  <Button
                    size="sm"
                    icon={<CheckCircle2 className="h-4 w-4" />}
                    onClick={() => finalizeMutation.mutate(run.id)}
                  >
                    Finalize Run
                  </Button>
                ) : null}
              </div>

              <div className="divide-y divide-border">
                {run.entries.map((entry) => (
                  <div key={entry.id} className="space-y-2 py-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="font-medium text-ink">
                          {entry.staffProfile.fullName} ({entry.staffProfile.designation})
                        </div>
                        <div className="font-mono text-xs text-ink-muted tabular-nums">
                          Base ₹{entry.baseSalary} + OT ₹{entry.overtimePay} + Bonus ₹{entry.bonuses} − Adv ₹{entry.advancesDeducted} − Ded ₹{entry.deductions} = Net ₹{entry.netPay}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={statusTone(entry.status)}>{entry.status}</Badge>
                        <span className="font-mono text-xs font-semibold tabular-nums">
                          Outstanding: ₹{entry.outstandingAmount}
                        </span>
                        {run.status !== 'DRAFT' && Number(entry.outstandingAmount) > 0 ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<IndianRupee className="h-3.5 w-3.5" />}
                            onClick={() => {
                              setFormErr(null);
                              setPayTarget(entry);
                              setPayAmount(entry.outstandingAmount);
                            }}
                          >
                            Record Payment
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {entry.payments.length > 0 ? (
                      <div className="rounded bg-surface-muted/60 px-3 py-2 text-xs">
                        <span className="font-semibold text-ink">Payment History: </span>
                        {entry.payments.map((p) => (
                          <span key={p.id} className="mr-3 font-mono text-ink-muted tabular-nums">
                            {p.paymentDate.slice(0, 10)}: ₹{p.amount} ({p.paymentMethod}
                            {p.isAdvance ? ' Advance' : ''})
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Payroll Run"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Period Start"
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              required
            />
            <TextField
              label="Period End"
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              required
            />
          </div>
          <SelectField
            label="Employee"
            value={staffId}
            onChange={(e) => {
              const id = e.target.value;
              setStaffId(id);
              const found = staff?.find((s) => s.id === id);
              if (found) setBaseSalary(found.baseSalaryRate);
            }}
            required
          >
            <option value="">Select staff...</option>
            {staff?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName} (Rate: ₹{s.baseSalaryRate})
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <TextField
              label="Base Salary (₹)"
              type="number"
              step="0.01"
              value={baseSalary}
              onChange={(e) => setBaseSalary(e.target.value)}
              required
            />
            <TextField
              label="Overtime (₹)"
              type="number"
              step="0.01"
              value={overtimePay}
              onChange={(e) => setOvertimePay(e.target.value)}
            />
            <TextField
              label="Bonuses (₹)"
              type="number"
              step="0.01"
              value={bonuses}
              onChange={(e) => setBonuses(e.target.value)}
            />
            <TextField
              label="Advances Ded. (₹)"
              type="number"
              step="0.01"
              value={advancesDeducted}
              onChange={(e) => setAdvancesDeducted(e.target.value)}
            />
            <TextField
              label="Deductions (₹)"
              type="number"
              step="0.01"
              value={deductions}
              onChange={(e) => setDeductions(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Create Draft Run
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Record Payout: ${payTarget?.staffProfile.fullName ?? ''}`}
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Payment Date"
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              required
            />
            <SelectField
              label="Payment Method"
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethodCode)}
            >
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </SelectField>
          </div>
          <label className="flex items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={isAdvance}
              onChange={(e) => setIsAdvance(e.target.checked)}
            />
            Mark as salary advance
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPayTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={payMutation.isPending}>
              Save Payment
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
