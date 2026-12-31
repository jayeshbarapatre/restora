import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BranchMonthlyTargetProgress } from '@restora/shared-types';
import { Target } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';
import { AlertBanner, Button, Card, Dialog, TextField } from './ui';

const rupees = (value: string | number) =>
  `₹${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const MonthlyTargetCard: React.FC<{ target: BranchMonthlyTargetProgress }> = ({
  target,
}) => {
  const { selectedRestaurantId, selectedBranchId, can } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'PUT',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/sales-target`,
        { body: { month: target.month, targetAmount: Number(amount) } }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      setOpen(false);
    },
    onError: (err) =>
      setFormErr(err instanceof Error ? err.message : 'Unable to save the target'),
  });

  const monthName = new Date(`${target.month}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const remaining = Number(target.remainingAmount ?? 0);
  const percent = target.targetAmount
    ? Math.max(0, Math.floor((Number(target.achievedAmount) / Number(target.targetAmount)) * 100))
    : 0;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-base-content">
          <Target className="h-4 w-4 text-primary" />
          {monthName} Revenue Target
        </h2>
        {can('financial.pnl:read') ? (
          <Button
            size="sm"
            variant={target.targetAmount ? 'secondary' : 'primary'}
            onClick={() => {
              setAmount(target.targetAmount ?? '');
              setFormErr(null);
              setOpen(true);
            }}
          >
            {target.targetAmount ? 'Change Target' : 'Set Target'}
          </Button>
        ) : null}
      </div>

      {target.targetAmount ? (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-base-content tabular-nums">
            <span className="text-2xl font-semibold">{rupees(target.achievedAmount)}</span> of{' '}
            {rupees(target.targetAmount)} ({percent}%)
          </p>
          <progress
            className={`progress w-full ${remaining > 0 ? 'progress-primary' : 'progress-success'}`}
            value={Math.min(percent, 100)}
            max={100}
            aria-label={`${monthName} revenue target progress`}
          />
          <p className="text-sm text-base-content/70 tabular-nums">
            {remaining > 0
              ? `${rupees(remaining)} left to earn · ${target.daysLeft} ${
                  target.daysLeft === 1 ? 'day' : 'days'
                } left, including today · about ${rupees(remaining / target.daysLeft)} per day`
              : 'Target achieved'}
          </p>
        </div>
      ) : (
        <p className="mt-2 text-sm text-base-content/70 tabular-nums">
          {rupees(target.achievedAmount)} earned so far this month. No target set yet.
        </p>
      )}

      <Dialog open={open} onClose={() => setOpen(false)} title={`${monthName} Revenue Target`}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <TextField
            label="Target for this month (₹)"
            type="number"
            min="1"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              Save Target
            </Button>
          </div>
        </form>
      </Dialog>
    </Card>
  );
};
