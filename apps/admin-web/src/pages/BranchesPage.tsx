import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Compass, Edit2, Map as MapIcon, MapPin, Plus, Power } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { LocationMapPicker } from '../components/LocationMapPicker';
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

interface BranchRow {
  id: string;
  restaurantId: string;
  name: string;
  slug: string;
  code: string;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  latitude: string | number;
  longitude: string | number;
  phone: string;
  status: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE' | 'ARCHIVED';
  isAcceptingOnlineOrders: boolean;
  upiVpa: string | null;
  upiPayeeName: string | null;
}

export const BranchesPage: React.FC = () => {
  const { me, selectedRestaurantId, setSelectedBranchId, can } = useAuth();
  const queryClient = useQueryClient();
  const isSuperAdmin = Boolean(me?.user.isSuperAdmin);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<BranchRow | null>(null);
  const [statusTarget, setStatusTarget] = useState<{
    branch: BranchRow;
    nextStatus: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE' | 'ARCHIVED';
  } | null>(null);
  const [statusReason, setStatusReason] = useState('');

  const [formState, setFormState] = useState({
    name: '',
    slug: '',
    code: '',
    addressLine1: '',
    city: '',
    state: 'MH',
    postalCode: '',
    latitude: '18.52043',
    longitude: '73.856744',
    phone: '',
    upiVpa: '',
    upiPayeeName: '',
  });
  const [formErr, setFormErr] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [locating, setLocating] = useState(false);

  const handleFindFromAddress = async () => {
    const queries = [
      [formState.addressLine1, formState.city, formState.state, formState.postalCode, 'India']
        .map((s) => s.trim())
        .filter(Boolean)
        .join(', '),
      [formState.city, formState.state, formState.postalCode, 'India']
        .map((s) => s.trim())
        .filter(Boolean)
        .join(', '),
    ];
    setLocating(true);
    setFormErr(null);
    try {
      for (const q of queries) {
        if (!q) continue;
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
          { headers: { Accept: 'application/json' } }
        );
        if (!res.ok) continue;
        const rows = (await res.json()) as Array<{ lat?: string; lon?: string }>;
        if (rows[0]?.lat && rows[0]?.lon) {
          setFormState((s) => ({
            ...s,
            latitude: Number(rows[0].lat).toFixed(6),
            longitude: Number(rows[0].lon).toFixed(6),
          }));
          setShowMap(true);
          return;
        }
      }
      setFormErr('Could not find coordinates for this address. Try "Pick on Map" or "Use Live GPS".');
    } catch {
      setFormErr('Unable to reach OpenStreetMap geocoding right now.');
    } finally {
      setLocating(false);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setFormErr('Geolocation is not supported by this browser.');
      return;
    }
    setLocating(true);
    setFormErr(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setFormState((s) => ({
          ...s,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
        setShowMap(true);
        setLocating(false);
      },
      () => {
        setLocating(false);
        setFormErr('Unable to read GPS location. Try "Find from Address" or "Pick on Map".');
      }
    );
  };

  const { data: branches, isLoading, error } = useQuery({
    queryKey: ['restaurants', selectedRestaurantId, 'branches', search, statusFilter],
    enabled: Boolean(selectedRestaurantId),
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      const queryStr = qs.toString();
      return apiClient.request<BranchRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches${queryStr ? `?${queryStr}` : ''}`
      );
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.request<BranchRow>(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches`,
        {
          body: {
            name: formState.name,
            slug: formState.slug,
            code: formState.code.toUpperCase(),
            addressLine1: formState.addressLine1,
            city: formState.city,
            state: formState.state,
            postalCode: formState.postalCode,
            latitude: Number(formState.latitude),
            longitude: Number(formState.longitude),
            phone: formState.phone,
            ...(formState.upiVpa.trim() ? { upiVpa: formState.upiVpa.trim() } : {}),
            ...(formState.upiPayeeName.trim()
              ? { upiPayeeName: formState.upiPayeeName.trim() }
              : {}),
          },
        }
      ),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['restaurants', selectedRestaurantId] });
      queryClient.invalidateQueries({ queryKey: ['platform'] });
      setSelectedBranchId(created.id);
      setCreateOpen(false);
      setFormErr(null);
    },
    onError: (err) => {
      setFormErr(err instanceof Error ? err.message : 'Failed to create branch');
    },
  });

  const editMutation = useMutation({
    mutationFn: () =>
      apiClient.request<BranchRow>(
        'PATCH',
        `/restaurants/${selectedRestaurantId}/branches/${editTarget!.id}`,
        {
          body: {
            name: formState.name,
            addressLine1: formState.addressLine1,
            city: formState.city,
            state: formState.state,
            postalCode: formState.postalCode,
            latitude: Number(formState.latitude),
            longitude: Number(formState.longitude),
            phone: formState.phone,
            upiVpa: formState.upiVpa.trim() || null,
            upiPayeeName: formState.upiPayeeName.trim() || null,
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['restaurants', selectedRestaurantId] });
      setEditTarget(null);
      setFormErr(null);
    },
    onError: (err) => {
      setFormErr(err instanceof Error ? err.message : 'Failed to update branch');
    },
  });

  const statusMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'PATCH',
        `/restaurants/${selectedRestaurantId}/branches/${statusTarget!.branch.id}/status`,
        {
          body: {
            status: statusTarget!.nextStatus,
            ...(statusReason.trim() ? { reason: statusReason.trim() } : {}),
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['restaurants', selectedRestaurantId] });
      queryClient.invalidateQueries({ queryKey: ['platform'] });
      setStatusTarget(null);
      setStatusReason('');
    },
    onError: (err) => {
      setFormErr(err instanceof Error ? err.message : 'Failed to change branch status');
    },
  });

  const openEdit = (branch: BranchRow) => {
    setFormErr(null);
    setFormState({
      name: branch.name,
      slug: branch.slug,
      code: branch.code,
      addressLine1: branch.addressLine1,
      city: branch.city,
      state: branch.state,
      postalCode: branch.postalCode,
      latitude: String(branch.latitude),
      longitude: String(branch.longitude),
      phone: branch.phone,
      upiVpa: branch.upiVpa ?? '',
      upiPayeeName: branch.upiPayeeName ?? '',
    });
    setEditTarget(branch);
  };

  if (!selectedRestaurantId) {
    return (
      <EmptyState
        title="Select a restaurant first"
        description="Choose a restaurant from the header to view and manage branches."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Branch Management"
        subtitle="Dynamically create, configure, activate, deactivate, and archive branches."
        actions={
          isSuperAdmin ? (
            <Button
              icon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setFormErr(null);
                setFormState({
                  name: '',
                  slug: '',
                  code: '',
                  addressLine1: '',
                  city: '',
                  state: 'MH',
                  postalCode: '',
                  latitude: '18.52043',
                  longitude: '73.856744',
                  phone: '',
                  upiVpa: '',
                  upiPayeeName: '',
                });
                setCreateOpen(true);
              }}
            >
              Add Branch
            </Button>
          ) : undefined
        }
      />

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <TextField
              label="Search branches"
              placeholder="Search by branch name, code, or city..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <SelectField
            label="Lifecycle Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="INACTIVE">INACTIVE</option>
            <option value="MAINTENANCE">MAINTENANCE</option>
            <option value="ARCHIVED">ARCHIVED</option>
          </SelectField>
        </div>
      </Card>

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : !branches || branches.length === 0 ? (
        <EmptyState
          title="No branches found"
          description="No branches match your permissions or filters in this restaurant."
        />
      ) : (
        <ResponsiveDataView
          items={branches}
          getKey={(b) => b.id}
          columns={[
            {
              key: 'name',
              header: 'Branch',
              render: (b) => (
                <div>
                  <div className="font-medium text-base-content">{b.name}</div>
                  <div className="text-xs text-base-content/70">
                    {b.code} · /{b.slug}
                  </div>
                </div>
              ),
            },
            {
              key: 'location',
              header: 'Location & Phone',
              render: (b) => (
                <div className="text-xs">
                  <div className="text-base-content">
                    {b.city}, {b.state}
                  </div>
                  <div className="text-base-content/70">{b.phone}</div>
                </div>
              ),
            },
            {
              key: 'upi',
              header: 'UPI Identity',
              render: (b) => (
                <div className="text-xs text-base-content/70">
                  {b.upiVpa ?? 'Not configured'}
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (b) => (
                <div className="flex flex-col gap-1">
                  <Badge tone={statusTone(b.status)}>{b.status}</Badge>
                  <span className="text-[11px] text-base-content/70">
                    Online: {b.isAcceptingOnlineOrders ? 'Open' : 'Paused'}
                  </span>
                </div>
              ),
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (b) => (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setSelectedBranchId(b.id)}
                  >
                    Focus
                  </Button>
                  {isSuperAdmin || can('branch:create_manage', selectedRestaurantId, b.id) ? (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Edit2 className="h-3.5 w-3.5" />}
                        onClick={() => openEdit(b)}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Power className="h-3.5 w-3.5" />}
                        onClick={() => {
                          setFormErr(null);
                          setStatusTarget({
                            branch: b,
                            nextStatus: b.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                          });
                        }}
                      >
                        {b.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                      </Button>
                      {b.status !== 'ARCHIVED' ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Archive className="h-3.5 w-3.5" />}
                          onClick={() => {
                            setFormErr(null);
                            setStatusTarget({ branch: b, nextStatus: 'ARCHIVED' });
                          }}
                        >
                          Archive
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              ),
            },
          ]}
          renderMobileCard={(b) => (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-base-content">{b.name}</div>
                  <div className="text-xs text-base-content/70">
                    {b.code} · {b.city}
                  </div>
                </div>
                <Badge tone={statusTone(b.status)}>{b.status}</Badge>
              </div>
              <div className="text-xs text-base-content/70">
                UPI: <span>{b.upiVpa ?? 'Not set'}</span> · Phone:{' '}
                <span>{b.phone}</span>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setSelectedBranchId(b.id)}
                >
                  Focus
                </Button>
                {isSuperAdmin || can('branch:create_manage', selectedRestaurantId, b.id) ? (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(b)}>
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setStatusTarget({
                          branch: b,
                          nextStatus: b.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                        })
                      }
                    >
                      {b.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                    </Button>
                    {b.status !== 'ARCHIVED' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setStatusTarget({ branch: b, nextStatus: 'ARCHIVED' })
                        }
                      >
                        Archive
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>
          )}
        />
      )}

      {/* Create / Edit Branch Dialog */}
      <Dialog
        open={createOpen || Boolean(editTarget)}
        onClose={() => {
          setCreateOpen(false);
          setEditTarget(null);
        }}
        title={editTarget ? `Configure Branch: ${editTarget.name}` : 'Create Branch'}
        description="Each branch stores independent coordinates, phone, and UPI VPA settings."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (editTarget) {
              editMutation.mutate();
            } else {
              createMutation.mutate();
            }
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <TextField
            label="Branch Name"
            placeholder="Dhruv"
            value={formState.name}
            onChange={(e) => {
              const nameVal = e.target.value;
              setFormState((s) => ({
                ...s,
                name: nameVal,
                ...(!editTarget
                  ? {
                      slug: nameVal
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-|-$/g, ''),
                    }
                  : {}),
              }));
            }}
            required
          />
          {!editTarget ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextField
                label="Slug"
                placeholder="dhruv"
                value={formState.slug}
                onChange={(e) => setFormState((s) => ({ ...s, slug: e.target.value }))}
                required
              />
              <TextField
                label="Branch Code"
                placeholder="PEC-DHRUV"
                value={formState.code}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, code: e.target.value.toUpperCase() }))
                }
                required
              />
            </div>
          ) : null}

          <TextField
            label="Address Line 1"
            value={formState.addressLine1}
            onChange={(e) =>
              setFormState((s) => ({ ...s, addressLine1: e.target.value }))
            }
            required
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <TextField
              label="City"
              value={formState.city}
              onChange={(e) => setFormState((s) => ({ ...s, city: e.target.value }))}
              required
            />
            <TextField
              label="State"
              value={formState.state}
              onChange={(e) => setFormState((s) => ({ ...s, state: e.target.value }))}
              required
            />
            <TextField
              label="Postal Code"
              value={formState.postalCode}
              onChange={(e) =>
                setFormState((s) => ({ ...s, postalCode: e.target.value }))
              }
              required
            />
          </div>

          <div className="space-y-2 rounded-lg border border-base-300 bg-base-200/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-base-content/70">
                Branch Map Location
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={locating}
                  icon={<MapPin className="h-3.5 w-3.5" />}
                  onClick={() => void handleFindFromAddress()}
                >
                  Find from Address
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  icon={<Compass className="h-3.5 w-3.5" />}
                  onClick={handleUseGps}
                >
                  Use Live GPS
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  icon={<MapIcon className="h-3.5 w-3.5" />}
                  onClick={() => setShowMap((v) => !v)}
                >
                  {showMap ? 'Hide Map' : 'Pick on Map'}
                </Button>
              </div>
            </div>

            {showMap && (
              <LocationMapPicker
                latitude={Number(formState.latitude) || 22.992177}
                longitude={Number(formState.longitude) || 72.624767}
                onSelectLocation={(lat, lon) =>
                  setFormState((s) => ({
                    ...s,
                    latitude: String(lat),
                    longitude: String(lon),
                  }))
                }
              />
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <TextField
              label="Latitude"
              type="number"
              step="0.000001"
              value={formState.latitude}
              onChange={(e) =>
                setFormState((s) => ({ ...s, latitude: e.target.value }))
              }
              required
            />
            <TextField
              label="Longitude"
              type="number"
              step="0.000001"
              value={formState.longitude}
              onChange={(e) =>
                setFormState((s) => ({ ...s, longitude: e.target.value }))
              }
              required
            />
            <TextField
              label="Branch Phone"
              value={formState.phone}
              onChange={(e) => setFormState((s) => ({ ...s, phone: e.target.value }))}
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Branch UPI VPA"
              placeholder="dhruv.pec@upi"
              value={formState.upiVpa}
              onChange={(e) => setFormState((s) => ({ ...s, upiVpa: e.target.value }))}
            />
            <TextField
              label="UPI Payee Name"
              placeholder="Prabhu Egg Center Dhruv"
              value={formState.upiPayeeName}
              onChange={(e) =>
                setFormState((s) => ({ ...s, upiPayeeName: e.target.value }))
              }
            />
          </div>

          {formState.upiVpa.trim() && (
            <div className="flex items-center gap-4 rounded-lg border border-base-300 bg-base-200/60 p-3">
              <div className="shrink-0 rounded-md bg-white p-2">
                <QRCodeSVG
                  value={`upi://pay?pa=${encodeURIComponent(formState.upiVpa.trim())}&pn=${encodeURIComponent(formState.upiPayeeName.trim() || formState.name || 'Restora')}&cu=INR`}
                  size={84}
                />
              </div>
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-base-content">Live UPI Scanner Preview</p>
                <p className="mt-0.5 truncate text-base-content/70">
                  UPI ID: {formState.upiVpa.trim()}
                </p>
                <p className="mt-1 text-[11px] text-base-content/65">
                  Customer checkout QR codes update automatically from this UPI ID &amp; Payee Name.
                </p>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              onClick={() => {
                setCreateOpen(false);
                setEditTarget(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              loading={createMutation.isPending || editMutation.isPending}
            >
              {editTarget ? 'Save Changes' : 'Create Branch'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Activate / Deactivate / Archive Confirmation */}
      <Dialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        title={
          statusTarget
            ? `Change Branch Status → ${statusTarget.nextStatus}`
            : 'Change Branch Status'
        }
        description={
          statusTarget
            ? `Updating ${statusTarget.branch.name}. Deactivating or archiving pauses online ordering immediately and is audit logged.`
            : undefined
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            statusMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <TextField
            label="Reason (Audit Log)"
            placeholder="e.g. Scheduled renovation or temporary closure"
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setStatusTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={statusTarget?.nextStatus === 'ARCHIVED' ? 'danger' : 'primary'}
              loading={statusMutation.isPending}
            >
              Confirm {statusTarget?.nextStatus}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
