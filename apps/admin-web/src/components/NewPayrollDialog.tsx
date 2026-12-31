import React, { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PayrollPreviewDto, PayrollPreviewEntryDto } from '@restora/shared-types';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';
import { AlertBanner, Button, Dialog, SelectField, SkeletonBlock, TextField } from './ui';

const MONEY_FIELDS = [
  ['baseSalary', 'Salary (₹)'],
  ['overtimePay', 'Overtime (₹)'],
  ['bonuses', 'Bonus (₹)'],
  ['advancesDeducted', 'Advance taken (₹)'],
  ['deductions', 'Deductions (₹)'],
] as const;
type MoneyField = (typeof MONEY_FIELDS)[number][0];
type Edits = Record<string, Partial<Record<MoneyField, string>> & { include?: boolean }>;

const RATE_UNIT = { MONTHLY: 'month', DAILY: 'day', HOURLY: 'hour' };

const pad = (n: number) => String(n).padStart(2, '0');
function monthRange(offset: number) {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const last = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  const prefix = `${first.getFullYear()}-${pad(first.getMonth() + 1)}-`;
  return { start: `${prefix}01`, end: `${prefix}${pad(last.getDate())}` };
}

const rupees = (n: number) =>
  `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function hoursText(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ') || '0h';
}

export const NewPayrollDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();
  const queryClient = useQueryClient();
  const basePath = `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}`;

  const [period, setPeriod] = useState(() => monthRange(0));
  const [multiplier, setMultiplier] = useState('1');
  const [edits, setEdits] = useState<Edits>({});

  const changePeriod = (next: { start: string; end: string }) => {
    setPeriod(next);
    setEdits({});
  };

  const datesOk = Boolean(period.start && period.end && period.start <= period.end);
  const preview = useQuery({
    queryKey: [
      'branches', selectedRestaurantId, selectedBranchId, 'payroll-preview',
      period.start, period.end, multiplier,
    ],
    enabled: datesOk,
    staleTime: 0,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: () =>
      apiClient.request<PayrollPreviewDto>(
        'GET',
        `${basePath}/payroll-preview?periodStart=${period.start}&periodEnd=${period.end}&overtimeMultiplier=${multiplier}`
      ),
  });

  const data = datesOk && !preview.error ? preview.data : undefined;
  const updating = preview.isFetching;
  const existing = data?.existingRun ?? null;
  const locked = Boolean(existing && existing.status !== 'DRAFT');

  const rows = (data?.entries ?? []).map((entry) => {
    const edit = edits[entry.staffProfileId] ?? {};
    const text = Object.fromEntries(
      MONEY_FIELDS.map(([f]) => [f, edit[f] ?? entry[f]])
    ) as Record<MoneyField, string>;
    const num = (f: MoneyField) => Number(text[f] || 0);
    const net =
      Math.round(
        (num('baseSalary') + num('overtimePay') + num('bonuses') -
          num('advancesDeducted') - num('deductions')) * 100
      ) / 100;
    return { entry, text, net, include: edit.include ?? entry.include };
  });
  const chosen = rows.filter((r) => r.include);
  const total = chosen.reduce((sum, r) => sum + r.net, 0);
  const hasNegative = chosen.some((r) => r.net < 0);

  const update = (id: string, change: Edits[string]) =>
    setEdits((all) => ({ ...all, [id]: { ...all[id], ...change } }));

  const save = useMutation({
    mutationFn: () =>
      apiClient.request('POST', `${basePath}/payroll-runs`, {
        body: {
          periodStart: period.start,
          periodEnd: period.end,
          ...(existing ? { replaceDraftRunId: existing.id } : {}),
          entries: chosen.map(({ entry, text }) => ({
            staffProfileId: entry.staffProfileId,
            ...Object.fromEntries(MONEY_FIELDS.map(([f]) => [f, Number(text[f] || 0)])),
          })),
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      onClose();
    },
  });

  return (
    <Dialog
      open
      onClose={onClose}
      wide
      title="New Payroll Run"
      description="Salary and overtime are filled in from attendance. Check them and change anything you need."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="space-y-3"
      >
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => changePeriod(monthRange(0))}>
            This month
          </Button>
          <Button size="sm" variant="secondary" onClick={() => changePeriod(monthRange(-1))}>
            Last month
          </Button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <TextField
            label="Period Start"
            type="date"
            value={period.start}
            onChange={(e) => changePeriod({ ...period, start: e.target.value })}
            required
          />
          <TextField
            label="Period End"
            type="date"
            value={period.end}
            onChange={(e) => changePeriod({ ...period, end: e.target.value })}
            required
          />
          <SelectField
            label="Overtime rate"
            value={multiplier}
            onChange={(e) => {
              setMultiplier(e.target.value);
              // Recalculate overtime, keep every other change
              setEdits((all) =>
                Object.fromEntries(
                  Object.entries(all).map(([id, v]) => [id, { ...v, overtimePay: undefined }])
                )
              );
            }}
          >
            <option value="1">Normal (1x)</option>
            <option value="1.5">1.5x</option>
            <option value="2">Double (2x)</option>
          </SelectField>
        </div>

        <details className="rounded-box bg-base-200 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-semibold">How is pay worked out?</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Monthly staff: absent cuts one day, half day cuts half a day, leave is paid.</li>
            <li>Daily and hourly staff: paid only for present days and half days.</li>
            <li>One day is 8 hours. Overtime is the hourly pay times the overtime rate.</li>
          </ul>
        </details>

        {!datesOk ? (
          <AlertBanner tone="warning">Period start must be on or before period end.</AlertBanner>
        ) : preview.error ? (
          <AlertBanner tone="error">{(preview.error as Error).message}</AlertBanner>
        ) : !data ? (
          <SkeletonBlock rows={4} />
        ) : (
          <>
            {locked ? (
              <AlertBanner tone="warning">
                Payroll for these dates is already finalized and cannot be changed. Choose other
                dates.
              </AlertBanner>
            ) : existing ? (
              <AlertBanner tone="warning">
                A draft for these dates already exists ({rupees(Number(existing.totalNet))}). Saving
                will replace it. Its bonuses and advances are kept below.
              </AlertBanner>
            ) : null}
            {data.movedToOtherBranch.length > 0 ? (
              <AlertBanner tone="info">
                Moved to another branch in this period, so not listed:{' '}
                {data.movedToOtherBranch.join(', ')}. Agree their pay with that branch.
              </AlertBanner>
            ) : null}
            {rows.length === 0 ? (
              <AlertBanner tone="info">No staff to pay for these dates.</AlertBanner>
            ) : (
              <ul className="space-y-3">
                {rows.map((row) => (
                  <StaffRow
                    key={row.entry.staffProfileId}
                    {...row}
                    disabled={locked}
                    onChange={(change) => update(row.entry.staffProfileId, change)}
                  />
                ))}
              </ul>
            )}
          </>
        )}

        {save.error ? (
          <AlertBanner tone="error">{(save.error as Error).message}</AlertBanner>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-base-300 pt-3">
          <div className="text-sm font-semibold tabular-nums" aria-live="polite">
            {chosen.length} staff · Total to pay {rupees(total)}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={save.isPending}
              disabled={!data || updating || locked || chosen.length === 0 || hasNegative}
            >
              {existing && !locked ? 'Replace Draft' : 'Create Draft Run'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
};

const StaffRow: React.FC<{
  entry: PayrollPreviewEntryDto;
  text: Record<MoneyField, string>;
  net: number;
  include: boolean;
  disabled: boolean;
  onChange: (change: Edits[string]) => void;
}> = ({ entry, text, net, include, disabled, onChange }) => {
  const { days } = entry;
  return (
    <li
      aria-label={entry.fullName}
      className={`rounded-box border border-base-300 p-3 ${include ? '' : 'bg-base-200'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="checkbox checkbox-primary checkbox-sm mt-0.5"
            checked={include}
            disabled={disabled}
            onChange={(e) => onChange({ include: e.target.checked })}
            aria-label={`Include ${entry.fullName}`}
          />
          <span>
            <span className="block text-sm font-semibold">{entry.fullName}</span>
            <span className="block text-xs text-base-content/70 tabular-nums">
              {entry.designation} · ₹{entry.baseSalaryRate} per {RATE_UNIT[entry.salaryType]}
            </span>
          </span>
        </label>
        <span className="text-sm font-semibold tabular-nums">
          {include ? `Net ${rupees(net)}` : 'Not included'}
        </span>
      </div>
      <p className="mt-2 text-xs tabular-nums">
        Present {days.present} · Half day {days.halfDay} · Absent {days.absent} · Leave {days.leave}{' '}
        · Not marked {days.unmarked} · Overtime {hoursText(entry.overtimeMinutes)}
      </p>
      {entry.warnings.length > 0 ? (
        <ul className="mt-2 space-y-0.5 border-l-4 border-warning pl-2 text-xs">
          {entry.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
      {include ? (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {MONEY_FIELDS.map(([field, label]) => (
            <TextField
              key={field}
              label={label}
              type="number"
              min="0"
              step="0.01"
              value={text[field]}
              disabled={disabled}
              onChange={(e) => onChange({ [field]: e.target.value })}
            />
          ))}
        </div>
      ) : null}
      {include && net < 0 ? (
        <p className="mt-2 text-xs font-semibold text-error">
          Advance and deductions are more than the pay. Lower them to continue.
        </p>
      ) : null}
    </li>
  );
};
