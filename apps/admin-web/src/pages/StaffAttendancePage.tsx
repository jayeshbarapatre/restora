import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ATTENDANCE_STATUSES,
  SALARY_TYPES,
  type AttendanceStatus,
  type SalaryType,
} from '@restora/shared-types';
import { ArrowRightLeft, Plus } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  PageHeader,
  ResponsiveDataView,
  SelectField,
  SkeletonBlock,
  statusTone,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

interface StaffRow {
  id: string;
  employeeCode: string;
  fullName: string;
  phone: string | null;
  designation: string;
  joiningDate: string;
  salaryType: SalaryType;
  baseSalaryRate: string;
  employmentStatus: string;
  transfers: Array<{
    id: string;
    effectiveDate: string;
    reason: string | null;
    fromBranch: { name: string };
    toBranch: { name: string };
  }>;
}

interface AttendanceRow {
  id: string;
  staffProfileId: string;
  status: AttendanceStatus;
  overtimeMinutes: number;
  notes: string | null;
  staffProfile: {
    id: string;
    employeeCode: string;
    fullName: string;
    designation: string;
  };
}

const MAX_OVERTIME_MINUTES = 720;

function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return [hours ? `${hours}h` : '', minutes || !hours ? `${minutes}m` : ''].filter(Boolean).join(' ');
}

/** Overtime box of one employee. The parent remounts it when the saved value or date changes. */
const OvertimeField: React.FC<{
  employeeName: string;
  record: AttendanceRow | undefined;
  saving: boolean;
  onSave: (minutes: number) => void;
}> = ({ employeeName, record, saving, onSave }) => {
  const saved = record?.overtimeMinutes ?? 0;
  const [value, setValue] = useState(String(saved));
  const minutes = Number(value);
  const valid =
    value.trim() !== '' &&
    Number.isInteger(minutes) &&
    minutes >= 0 &&
    minutes <= MAX_OVERTIME_MINUTES;
  const notWorking = record?.status === 'ABSENT' || record?.status === 'LEAVE';
  const message = !record
    ? 'Mark attendance first'
    : !valid
      ? `Enter 0 to ${MAX_OVERTIME_MINUTES} whole minutes`
      : notWorking && saved > 0
        ? `Marked ${record.status} but has overtime. Set to 0 if wrong.`
        : formatMinutes(minutes);

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && minutes !== saved) onSave(minutes);
      }}
    >
      <label className="flex items-center gap-2 text-xs text-base-content">
        Overtime (min)
        <input
          type="number"
          min={0}
          max={MAX_OVERTIME_MINUTES}
          step={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={!record || saving || (notWorking && saved === 0)}
          aria-label={`Overtime minutes for ${employeeName}`}
          aria-invalid={!valid}
          className={`input input-sm w-20 tabular-nums ${valid ? '' : 'input-error'}`}
        />
      </label>
      {record && value !== String(saved) ? (
        <Button size="sm" type="submit" loading={saving} disabled={!valid}>
          Save
        </Button>
      ) : null}
      <span
        className={`text-xs ${valid ? 'text-base-content/70' : 'text-error'}`}
        aria-live="polite"
      >
        {message}
      </span>
    </form>
  );
};

export const StaffAttendancePage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'staff' | 'attendance'>('staff');
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));

  const [createOpen, setCreateOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<StaffRow | null>(null);
  const [toBranchId, setToBranchId] = useState('');
  const [transferReason, setTransferReason] = useState('');

  const [staffForm, setStaffForm] = useState({
    employeeCode: '',
    fullName: '',
    phone: '',
    designation: '',
    joiningDate: new Date().toISOString().slice(0, 10),
    salaryType: 'MONTHLY' as SalaryType,
    baseSalaryRate: '',
  });
  const [formErr, setFormErr] = useState<string | null>(null);

  const { data: staff, isLoading: staffLoading, error: staffError } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'staff'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<StaffRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/staff`
      ),
  });

  const { data: attendance } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'attendance', attDate],
    enabled: Boolean(selectedRestaurantId && selectedBranchId && tab === 'attendance'),
    queryFn: () =>
      apiClient.request<AttendanceRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/attendance?date=${attDate}`
      ),
  });

  const { data: allBranches } = useQuery({
    queryKey: ['restaurants', selectedRestaurantId, 'branches'],
    enabled: Boolean(selectedRestaurantId && transferTarget),
    queryFn: () =>
      apiClient.request<Array<{ id: string; name: string }>>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches`
      ),
  });

  const createStaffMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/staff`,
        {
          body: {
            employeeCode: staffForm.employeeCode.toUpperCase(),
            fullName: staffForm.fullName,
            ...(staffForm.phone.trim() ? { phone: staffForm.phone.trim() } : {}),
            designation: staffForm.designation,
            joiningDate: staffForm.joiningDate,
            salaryType: staffForm.salaryType,
            baseSalaryRate: Number(staffForm.baseSalaryRate),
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
    onError: (err) => setFormErr(err instanceof Error ? err.message : 'Failed to create staff'),
  });

  const transferMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/staff/${transferTarget!.id}/transfer`,
        {
          body: {
            toBranchId,
            effectiveDate: new Date().toISOString().slice(0, 10),
            ...(transferReason.trim() ? { reason: transferReason.trim() } : {}),
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      setTransferTarget(null);
      setTransferReason('');
      setFormErr(null);
    },
    onError: (err) => setFormErr(err instanceof Error ? err.message : 'Transfer failed'),
  });

  const markAttendanceMutation = useMutation({
    mutationFn: (vars: {
      staffProfileId: string;
      status: AttendanceStatus;
      overtimeMinutes?: number;
    }) =>
      apiClient.request(
        'PUT',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/attendance`,
        {
          body: {
            staffProfileId: vars.staffProfileId,
            attendanceDate: attDate,
            status: vars.status,
            // Sent only when overtime itself is being changed
            ...(vars.overtimeMinutes !== undefined
              ? { overtimeMinutes: vars.overtimeMinutes }
              : {}),
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
    },
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch"
        description="Choose a branch to manage employee profiles and attendance."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff Management & Attendance"
        subtitle="Manage branch employees, transfer history, and daily attendance."
        actions={
          <div className="flex gap-2">
            <Button
              variant={tab === 'staff' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setTab('staff')}
            >
              Staff Profiles
            </Button>
            <Button
              variant={tab === 'attendance' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setTab('attendance')}
            >
              Daily Attendance
            </Button>
            {tab === 'staff' ? (
              <Button
                size="sm"
                icon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  setFormErr(null);
                  setCreateOpen(true);
                }}
              >
                Add Staff
              </Button>
            ) : null}
          </div>
        }
      />

      {tab === 'staff' ? (
        staffLoading ? (
          <SkeletonBlock rows={4} />
        ) : staffError ? (
          <AlertBanner tone="error">{(staffError as Error).message}</AlertBanner>
        ) : !staff || staff.length === 0 ? (
          <EmptyState
            title="No staff profiles yet"
            description="Create employee profiles with designation, joining date, and salary rate."
          />
        ) : (
          <ResponsiveDataView
            items={staff}
            getKey={(s) => s.id}
            columns={[
              {
                key: 'name',
                header: 'Employee',
                render: (s) => (
                  <div>
                    <div className="font-medium text-base-content">{s.fullName}</div>
                    <div className="text-xs text-base-content/70">
                      {s.employeeCode} · {s.designation}
                    </div>
                  </div>
                ),
              },
              {
                key: 'salary',
                header: 'Compensation',
                render: (s) => (
                  <div className="text-xs tabular-nums">
                    ₹{s.baseSalaryRate} ({s.salaryType})
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (s) => (
                  <Badge tone={statusTone(s.employmentStatus)}>
                    {s.employmentStatus}
                  </Badge>
                ),
              },
              {
                key: 'transfers',
                header: 'Transfers',
                render: (s) =>
                  s.transfers.length > 0 ? (
                    <span className="text-xs text-base-content/70">
                      {s.transfers[0]!.fromBranch.name} → {s.transfers[0]!.toBranch.name}
                    </span>
                  ) : (
                    <span className="text-xs text-base-content/70">—</span>
                  ),
              },
              {
                key: 'actions',
                header: 'Actions',
                render: (s) => (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setFormErr(null);
                      setTransferTarget(s);
                    }}
                  >
                    Transfer
                  </Button>
                ),
              },
            ]}
            renderMobileCard={(s) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-semibold text-base-content">{s.fullName}</div>
                    <div className="text-xs text-base-content/70">
                      {s.employeeCode} · {s.designation}
                    </div>
                  </div>
                  <Badge tone={statusTone(s.employmentStatus)}>
                    {s.employmentStatus}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span>
                    ₹{s.baseSalaryRate} ({s.salaryType})
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setTransferTarget(s)}
                  >
                    Transfer
                  </Button>
                </div>
              </div>
            )}
          />
        )
      ) : (
        <Card className="space-y-4">
          <div className="max-w-xs">
            <TextField
              label="Attendance Date"
              type="date"
              value={attDate}
              onChange={(e) => setAttDate(e.target.value)}
            />
          </div>

          {markAttendanceMutation.isError ? (
            <AlertBanner tone="error">
              {markAttendanceMutation.error instanceof Error
                ? markAttendanceMutation.error.message
                : 'Attendance was not saved. Please try again.'}
            </AlertBanner>
          ) : null}

          {(staff ?? []).length === 0 ? (
            <EmptyState
              title="No staff to mark"
              description="Add staff profiles first before marking daily attendance."
            />
          ) : (
            <div className="divide-y divide-base-300">
              {(staff ?? []).map((emp) => {
                const existing = attendance?.find((a) => a.staffProfileId === emp.id);
                const saving =
                  markAttendanceMutation.isPending &&
                  markAttendanceMutation.variables?.staffProfileId === emp.id;
                return (
                  <div
                    key={emp.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="font-medium text-base-content">{emp.fullName}</div>
                      <div className="text-xs text-base-content/70">
                        {emp.employeeCode} · {emp.designation}
                      </div>
                      <div className="mt-1.5">
                        <OvertimeField
                          key={`${attDate}-${existing?.id ?? 'none'}-${existing?.overtimeMinutes ?? 0}`}
                          employeeName={emp.fullName}
                          record={existing}
                          saving={saving}
                          onSave={(overtimeMinutes) =>
                            existing &&
                            markAttendanceMutation.mutate({
                              staffProfileId: emp.id,
                              status: existing.status,
                              overtimeMinutes,
                            })
                          }
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ATTENDANCE_STATUSES.map((st) => (
                        <Button
                          key={st}
                          size="sm"
                          variant={existing?.status === st ? 'primary' : 'secondary'}
                          disabled={saving}
                          aria-pressed={existing?.status === st}
                          onClick={() =>
                            markAttendanceMutation.mutate({
                              staffProfileId: emp.id,
                              status: st,
                            })
                          }
                        >
                          {st}
                        </Button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Branch Staff Profile"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createStaffMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Employee Code"
              placeholder="EMP-01"
              value={staffForm.employeeCode}
              onChange={(e) =>
                setStaffForm((s) => ({
                  ...s,
                  employeeCode: e.target.value.toUpperCase(),
                }))
              }
              required
            />
            <TextField
              label="Full Name"
              value={staffForm.fullName}
              onChange={(e) =>
                setStaffForm((s) => ({ ...s, fullName: e.target.value }))
              }
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Designation"
              placeholder="Head Cook"
              value={staffForm.designation}
              onChange={(e) =>
                setStaffForm((s) => ({ ...s, designation: e.target.value }))
              }
              required
            />
            <TextField
              label="Joining Date"
              type="date"
              value={staffForm.joiningDate}
              onChange={(e) =>
                setStaffForm((s) => ({ ...s, joiningDate: e.target.value }))
              }
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField
              label="Salary Type"
              value={staffForm.salaryType}
              onChange={(e) =>
                setStaffForm((s) => ({
                  ...s,
                  salaryType: e.target.value as SalaryType,
                }))
              }
            >
              {SALARY_TYPES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Base Salary Rate (₹)"
              type="number"
              step="0.01"
              min="0"
              value={staffForm.baseSalaryRate}
              onChange={(e) =>
                setStaffForm((s) => ({ ...s, baseSalaryRate: e.target.value }))
              }
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createStaffMutation.isPending}>
              Save Staff
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(transferTarget)}
        onClose={() => setTransferTarget(null)}
        title={`Transfer Staff: ${transferTarget?.fullName ?? ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            transferMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <SelectField
            label="Destination Branch"
            value={toBranchId}
            onChange={(e) => setToBranchId(e.target.value)}
            required
          >
            <option value="">Select branch...</option>
            {(allBranches ?? [])
              .filter((b) => b.id !== selectedBranchId)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
          </SelectField>
          <TextField
            label="Reason"
            value={transferReason}
            onChange={(e) => setTransferReason(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setTransferTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={transferMutation.isPending}>
              Confirm Transfer
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
