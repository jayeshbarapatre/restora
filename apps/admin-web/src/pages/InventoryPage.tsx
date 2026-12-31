import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  INVENTORY_UNITS,
  type InventoryMovementType,
  type InventoryUnit,
} from '@restora/shared-types';
import { AlertTriangle, Plus } from 'lucide-react';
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
  StatCard,
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

interface InventoryPayload {
  items: Array<{
    id: string;
    sku: string;
    name: string;
    unit: InventoryUnit;
    openingStock: string;
    currentStock: string;
    reorderLevel: string;
    averageUnitCost: string;
    lowStockAlert: boolean;
    stockValuation: string;
  }>;
  totalStockValuation: string;
}

interface LedgerRow {
  id: string;
  movementType: InventoryMovementType;
  quantityDelta: string;
  unitCostSnapshot: string;
  totalCostSnapshot: string;
  notes: string | null;
  createdAt: string;
  inventoryItem: { sku: string; name: string; unit: InventoryUnit };
}

export const InventoryPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'items' | 'ledger'>('items');
  const [createOpen, setCreateOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const [itemForm, setItemForm] = useState({
    sku: '',
    name: '',
    unit: 'KG' as InventoryUnit,
    openingStock: '0',
    reorderLevel: '5',
    initialUnitCost: '0',
  });

  const [moveForm, setMoveForm] = useState({
    inventoryItemId: '',
    movementType: 'CONSUMPTION' as InventoryMovementType,
    quantity: '',
    direction: 'OUT' as 'IN' | 'OUT',
    notes: '',
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'inventory'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<InventoryPayload>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/inventory`
      ),
  });

  const { data: ledger } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'inventory-ledger'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId && tab === 'ledger'),
    queryFn: () =>
      apiClient.request<LedgerRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/inventory/ledger?page=1&limit=50`
      ),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/inventory`,
        {
          body: {
            sku: itemForm.sku.toUpperCase(),
            name: itemForm.name,
            unit: itemForm.unit,
            openingStock: Number(itemForm.openingStock),
            reorderLevel: Number(itemForm.reorderLevel),
            initialUnitCost: Number(itemForm.initialUnitCost),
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
    onError: (err) => setFormErr(err instanceof Error ? err.message : 'Failed to create item'),
  });

  const moveMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/inventory/movements`,
        {
          body: {
            inventoryItemId: moveForm.inventoryItemId,
            movementType: moveForm.movementType,
            quantity: Number(moveForm.quantity),
            ...(moveForm.movementType === 'ADJUSTMENT'
              ? { direction: moveForm.direction }
              : {}),
            ...(moveForm.notes.trim() ? { notes: moveForm.notes.trim() } : {}),
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      setMoveOpen(false);
      setFormErr(null);
    },
    onError: (err) => setFormErr(err instanceof Error ? err.message : 'Movement failed'),
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch"
        description="Choose a branch to manage inventory items and stock movements."
      />
    );
  }

  const lowStockCount = (data?.items ?? []).filter((i) => i.lowStockAlert).length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Inventory & Stock Ledger"
        subtitle="Track opening stock, consumption, wastage, adjustments, alerts, and stock valuation."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={tab === 'items' ? 'primary' : 'secondary'}
              onClick={() => setTab('items')}
            >
              Stock Items
            </Button>
            <Button
              size="sm"
              variant={tab === 'ledger' ? 'primary' : 'secondary'}
              onClick={() => setTab('ledger')}
            >
              Movement Ledger
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setFormErr(null);
                setMoveOpen(true);
              }}
            >
              Record Usage / Wastage
            </Button>
            <Button
              size="sm"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setFormErr(null);
                setCreateOpen(true);
              }}
            >
              Add Item
            </Button>
          </div>
        }
      />

      {data ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard label="Inventory Items" value={data.items.length} />
          <StatCard
            label="Minimum Stock Alerts"
            value={lowStockCount}
            icon={<AlertTriangle className="h-4 w-4" />}
          />
          <StatCard
            label="Total Stock Valuation"
            value={`₹${data.totalStockValuation}`}
          />
        </div>
      ) : null}

      {tab === 'items' ? (
        isLoading ? (
          <SkeletonBlock rows={4} />
        ) : error ? (
          <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title="No inventory items yet"
            description="Add raw materials (eggs, oil, flour, spices) with opening stock and minimum reorder thresholds."
          />
        ) : (
          <ResponsiveDataView
            items={data.items}
            getKey={(i) => i.id}
            columns={[
              {
                key: 'item',
                header: 'Item',
                render: (i) => (
                  <div>
                    <div className="font-medium text-ink">{i.name}</div>
                    <div className="font-mono text-xs text-ink-muted">{i.sku}</div>
                  </div>
                ),
              },
              {
                key: 'stock',
                header: 'Current / Min',
                render: (i) => (
                  <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span>
                      {i.currentStock} {i.unit}
                    </span>
                    {i.lowStockAlert ? (
                      <Badge tone="danger">LOW (&le; {i.reorderLevel})</Badge>
                    ) : (
                      <Badge tone="success">OK</Badge>
                    )}
                  </div>
                ),
              },
              {
                key: 'cost',
                header: 'Avg Unit Cost',
                render: (i) => (
                  <span className="font-mono text-xs tabular-nums">
                    ₹{i.averageUnitCost}/{i.unit}
                  </span>
                ),
              },
              {
                key: 'val',
                header: 'Stock Value',
                render: (i) => (
                  <span className="font-mono text-xs font-semibold tabular-nums">
                    ₹{i.stockValuation}
                  </span>
                ),
              },
            ]}
            renderMobileCard={(i) => (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">{i.name}</span>
                  <Badge tone={i.lowStockAlert ? 'danger' : 'success'}>
                    {i.currentStock} {i.unit}
                  </Badge>
                </div>
                <div className="flex justify-between font-mono text-xs text-ink-muted">
                  <span>Avg ₹{i.averageUnitCost}</span>
                  <span>Val ₹{i.stockValuation}</span>
                </div>
              </div>
            )}
          />
        )
      ) : (
        <ResponsiveDataView
          items={ledger ?? []}
          getKey={(l) => l.id}
          columns={[
            {
              key: 'item',
              header: 'Item',
              render: (l) => (
                <span className="font-medium text-ink">
                  {l.inventoryItem.name} ({l.inventoryItem.sku})
                </span>
              ),
            },
            {
              key: 'type',
              header: 'Movement',
              render: (l) => <Badge tone="accent">{l.movementType}</Badge>,
            },
            {
              key: 'delta',
              header: 'Quantity Delta',
              render: (l) => (
                <span className="font-mono text-xs tabular-nums">
                  {l.quantityDelta} {l.inventoryItem.unit}
                </span>
              ),
            },
            {
              key: 'cost',
              header: 'Cost Snapshot',
              render: (l) => (
                <span className="font-mono text-xs tabular-nums">
                  ₹{l.totalCostSnapshot}
                </span>
              ),
            },
          ]}
          renderMobileCard={(l) => (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink">{l.inventoryItem.name}</span>
                <Badge tone="accent">{l.movementType}</Badge>
              </div>
              <div className="font-mono text-xs text-ink-muted">
                {l.quantityDelta} {l.inventoryItem.unit} · ₹{l.totalCostSnapshot}
              </div>
            </div>
          )}
        />
      )}

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Add Inventory Item">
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
              label="SKU"
              placeholder="INV-EGG"
              value={itemForm.sku}
              onChange={(e) =>
                setItemForm((s) => ({ ...s, sku: e.target.value.toUpperCase() }))
              }
              required
            />
            <TextField
              label="Item Name"
              placeholder="Eggs"
              value={itemForm.name}
              onChange={(e) => setItemForm((s) => ({ ...s, name: e.target.value }))}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <SelectField
              label="Unit"
              value={itemForm.unit}
              onChange={(e) =>
                setItemForm((s) => ({ ...s, unit: e.target.value as InventoryUnit }))
              }
            >
              {INVENTORY_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Opening"
              type="number"
              step="0.001"
              value={itemForm.openingStock}
              onChange={(e) =>
                setItemForm((s) => ({ ...s, openingStock: e.target.value }))
              }
            />
            <TextField
              label="Min Alert"
              type="number"
              step="0.001"
              value={itemForm.reorderLevel}
              onChange={(e) =>
                setItemForm((s) => ({ ...s, reorderLevel: e.target.value }))
              }
            />
            <TextField
              label="Unit Cost (₹)"
              type="number"
              step="0.01"
              value={itemForm.initialUnitCost}
              onChange={(e) =>
                setItemForm((s) => ({ ...s, initialUnitCost: e.target.value }))
              }
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Save Item
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
        title="Record Consumption, Wastage, or Adjustment"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            moveMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <SelectField
            label="Inventory Item"
            value={moveForm.inventoryItemId}
            onChange={(e) =>
              setMoveForm((s) => ({ ...s, inventoryItemId: e.target.value }))
            }
            required
          >
            <option value="">Select item...</option>
            {data?.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.currentStock} {i.unit})
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField
              label="Movement Type"
              value={moveForm.movementType}
              onChange={(e) =>
                setMoveForm((s) => ({
                  ...s,
                  movementType: e.target.value as InventoryMovementType,
                }))
              }
            >
              <option value="CONSUMPTION">CONSUMPTION (COGS)</option>
              <option value="WASTAGE">WASTAGE (COGS)</option>
              <option value="ADJUSTMENT">ADJUSTMENT</option>
              <option value="OPENING">OPENING</option>
            </SelectField>
            <TextField
              label="Quantity"
              type="number"
              step="0.001"
              min="0.001"
              value={moveForm.quantity}
              onChange={(e) =>
                setMoveForm((s) => ({ ...s, quantity: e.target.value }))
              }
              required
            />
          </div>
          {moveForm.movementType === 'ADJUSTMENT' ? (
            <SelectField
              label="Adjustment Direction"
              value={moveForm.direction}
              onChange={(e) =>
                setMoveForm((s) => ({
                  ...s,
                  direction: e.target.value as 'IN' | 'OUT',
                }))
              }
            >
              <option value="OUT">OUT (Decrease Stock)</option>
              <option value="IN">IN (Increase Stock)</option>
            </SelectField>
          ) : null}
          <TextField
            label="Notes"
            value={moveForm.notes}
            onChange={(e) => setMoveForm((s) => ({ ...s, notes: e.target.value }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setMoveOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={moveMutation.isPending}>
              Record Movement
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
