import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FOOD_TYPES, type BranchMenuItemDto, type FoodType } from '@restora/shared-types';
import { Pencil, Plus, Trash2 } from 'lucide-react';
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
  TextField,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/api';

const FOOD_TYPE_LABEL: Record<FoodType, string> = { VEG: 'Veg', EGG: 'Egg', NON_VEG: 'Non-veg' };

const EMPTY_FORM = {
  name: '',
  categoryName: '',
  price: '',
  foodType: 'EGG' as FoodType,
  description: '',
  imageUrl: '',
};

export const MenuPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId, can } = useAuth();
  const queryClient = useQueryClient();
  const canEdit = can('menu.catalog:manage');

  const [search, setSearch] = useState('');
  /** null: closed, 'new': adding, otherwise the item being edited */
  const [editing, setEditing] = useState<BranchMenuItemDto | 'new' | null>(null);
  const [deleting, setDeleting] = useState<BranchMenuItemDto | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const basePath = `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/menu`;
  const { data: items, isLoading, error } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'menu'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () => apiClient.request<BranchMenuItemDto[]>('GET', basePath),
  });
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: ['branches', selectedRestaurantId, selectedBranchId],
    });

  const saveMutation = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name.trim(),
        categoryName: form.categoryName.trim(),
        price: Number(form.price),
        foodType: form.foodType,
        description: form.description.trim() || null,
        imageUrl: form.imageUrl.trim() || null,
      };
      return editing === 'new'
        ? apiClient.request('POST', basePath, { body })
        : apiClient.request('PATCH', `${basePath}/${editing!.id}`, { body });
    },
    onSuccess: async () => {
      await refresh();
      setEditing(null);
    },
  });
  const availabilityMutation = useMutation({
    mutationFn: (vars: { id: string; isAvailable: boolean }) =>
      apiClient.request('PATCH', `${basePath}/${vars.id}`, {
        body: { isAvailable: vars.isAvailable },
      }),
    onSuccess: refresh,
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.request('DELETE', `${basePath}/${id}`),
    onSuccess: async () => {
      await refresh();
      setDeleting(null);
    },
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState title="Select a branch" description="Choose a branch to manage its menu." />
    );
  }

  const openForm = (item: BranchMenuItemDto | 'new') => {
    saveMutation.reset();
    setForm(
      item === 'new'
        ? EMPTY_FORM
        : {
            name: item.name,
            categoryName: item.categoryName,
            price: item.price,
            foodType: item.foodType,
            description: item.description ?? '',
            imageUrl: item.imageUrl ?? '',
          }
    );
    setEditing(item);
  };

  const q = search.trim().toLowerCase();
  const matches = (items ?? []).filter(
    (i) => i.name.toLowerCase().includes(q) || i.categoryName.toLowerCase().includes(q)
  );
  const onMenu = matches.filter((i) => i.isAvailable);
  const offMenu = matches.filter((i) => !i.isAvailable);
  const categories = [...new Set((items ?? []).map((i) => i.categoryName))];

  const renderItem = (item: BranchMenuItemDto) => {
    const busy =
      availabilityMutation.isPending && availabilityMutation.variables?.id === item.id;
    return (
      <li
        key={item.id}
        aria-label={item.name}
        className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-words font-medium text-base-content">{item.name}</span>
            <Badge tone="neutral">{FOOD_TYPE_LABEL[item.foodType]}</Badge>
            {!item.isShared ? <Badge tone="accent">This branch only</Badge> : null}
          </div>
          <p className="text-xs text-base-content/70">{item.categoryName}</p>
          {item.description ? (
            <p className="break-words text-xs text-base-content/70">{item.description}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="mr-2 font-semibold tabular-nums text-base-content">₹{item.price}</span>
          {canEdit ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                loading={busy}
                onClick={() =>
                  availabilityMutation.mutate({ id: item.id, isAvailable: !item.isAvailable })
                }
              >
                {item.isAvailable ? 'Hide' : 'Put Back'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                icon={<Pencil className="h-3.5 w-3.5" />}
                onClick={() => openForm(item)}
              >
                Edit
              </Button>
              {item.isAvailable || !item.isShared ? (
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => {
                    deleteMutation.reset();
                    setDeleting(item);
                  }}
                >
                  Delete
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Menu"
        subtitle="What customers can order from this branch. Changes here never affect other branches."
        actions={
          canEdit ? (
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => openForm('new')}>
              Add Item
            </Button>
          ) : null
        }
      />

      {availabilityMutation.isError ? (
        <AlertBanner tone="error">{(availabilityMutation.error as Error).message}</AlertBanner>
      ) : null}

      <Card>
        <TextField
          label="Search menu"
          type="search"
          placeholder="Search by item or category..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Card>

      {isLoading ? (
        <SkeletonBlock rows={5} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : (
        <>
          {onMenu.length === 0 ? (
            <EmptyState
              title={q ? 'No items matched' : 'No items on the menu'}
              description={q ? 'Try another name or category.' : 'Add the first item to start selling.'}
            />
          ) : (
            <Card>
              <h2 className="text-sm font-semibold text-base-content">
                On the menu ({onMenu.length})
              </h2>
              <ul className="divide-y divide-base-300">{onMenu.map(renderItem)}</ul>
            </Card>
          )}
          {offMenu.length > 0 ? (
            <Card>
              <h2 className="text-sm font-semibold text-base-content">
                Not on the menu ({offMenu.length})
              </h2>
              <p className="text-xs text-base-content/70">Customers cannot order these here.</p>
              <ul className="divide-y divide-base-300">{offMenu.map(renderItem)}</ul>
            </Card>
          ) : null}
        </>
      )}

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add Menu Item' : 'Edit Menu Item'}
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
        >
          {saveMutation.isError ? (
            <AlertBanner tone="error">{(saveMutation.error as Error).message}</AlertBanner>
          ) : null}
          <TextField
            label="Item Name"
            required
            minLength={2}
            maxLength={120}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              label="Category"
              required
              minLength={2}
              maxLength={80}
              list="menu-categories"
              value={form.categoryName}
              onChange={(e) => setForm({ ...form, categoryName: e.target.value })}
            />
            <datalist id="menu-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <TextField
              label="Price (₹)"
              type="number"
              min="0.01"
              max="100000"
              step="0.01"
              required
              value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
            />
          </div>
          <SelectField
            label="Food Type"
            value={form.foodType}
            onChange={(e) => setForm({ ...form, foodType: e.target.value as FoodType })}
          >
            {FOOD_TYPES.map((t) => (
              <option key={t} value={t}>
                {FOOD_TYPE_LABEL[t]}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Description (optional)"
            maxLength={400}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <TextField
            label="Photo link (optional)"
            type="url"
            pattern="https://.*"
            title="A link that starts with https://"
            maxLength={500}
            placeholder="https://..."
            value={form.imageUrl}
            onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={saveMutation.isPending}>
              Save Item
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? ''}?`}
      >
        <div className="space-y-4">
          {deleteMutation.isError ? (
            <AlertBanner tone="error">{(deleteMutation.error as Error).message}</AlertBanner>
          ) : null}
          <p className="text-sm text-base-content">
            {deleting?.isShared
              ? 'Customers will no longer be able to order it from this branch. Other branches keep it, and you can put it back later.'
              : 'It will be removed from this branch for good. Past orders keep their details.'}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleteMutation.isPending}
              onClick={() => deleting && deleteMutation.mutate(deleting.id)}
            >
              Delete Item
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
};
