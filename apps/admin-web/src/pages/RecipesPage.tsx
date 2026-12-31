import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INVENTORY_UNITS, type InventoryUnit } from '@restora/shared-types';
import { Plus } from 'lucide-react';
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

interface RecipeRow {
  id: string;
  dishName: string;
  categoryName: string;
  sellingPrice: string;
  yieldPortions: number;
  totalRecipeCost: string;
  costPerPortion: string;
  grossMarginPercent: string;
  ingredients: Array<{
    id: string;
    inventoryItemName: string;
    quantityRequired: string;
    unit: InventoryUnit;
    ingredientCost: string;
  }>;
}

export const RecipesPage: React.FC = () => {
  const { selectedRestaurantId, selectedBranchId } = useAuth();
  const queryClient = useQueryClient();

  const [dishOpen, setDishOpen] = useState(false);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const [dishForm, setDishForm] = useState({ name: '', categoryName: 'Egg Specials', sellingPrice: '' });
  const [recipeForm, setRecipeForm] = useState({
    menuItemId: '',
    yieldPortions: '1',
    inventoryItemId: '',
    quantityRequired: '',
    unit: 'PCS' as InventoryUnit,
  });

  const { data: recipes, isLoading, error } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'recipes'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId),
    queryFn: () =>
      apiClient.request<RecipeRow[]>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/recipes`
      ),
  });

  const { data: dishes } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'menu-items'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId && recipeOpen),
    queryFn: () =>
      apiClient.request<Array<{ id: string; name: string; sellingPrice: string }>>(
        'GET',
        `/restaurants/${selectedRestaurantId}/menu-items?branchId=${selectedBranchId}`
      ),
  });

  const { data: invPayload } = useQuery({
    queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'inventory'],
    enabled: Boolean(selectedRestaurantId && selectedBranchId && recipeOpen),
    queryFn: () =>
      apiClient.request<{ items: Array<{ id: string; name: string; unit: InventoryUnit }> }>(
        'GET',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/inventory`
      ),
  });

  const dishMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'POST',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/menu`,
        {
          body: {
            name: dishForm.name,
            categoryName: dishForm.categoryName,
            price: Number(dishForm.sellingPrice),
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId],
      });
      setDishOpen(false);
      setFormErr(null);
    },
    onError: (err) => setFormErr(err instanceof Error ? err.message : 'Failed to create dish'),
  });

  const recipeMutation = useMutation({
    mutationFn: () =>
      apiClient.request(
        'PUT',
        `/restaurants/${selectedRestaurantId}/branches/${selectedBranchId}/recipes`,
        {
          body: {
            menuItemId: recipeForm.menuItemId,
            yieldPortions: Number(recipeForm.yieldPortions || 1),
            ingredients: [
              {
                inventoryItemId: recipeForm.inventoryItemId,
                quantityRequired: Number(recipeForm.quantityRequired),
                unit: recipeForm.unit,
              },
            ],
          },
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['branches', selectedRestaurantId, selectedBranchId, 'recipes'],
      });
      setRecipeOpen(false);
      setFormErr(null);
    },
    onError: (err) => setFormErr(err instanceof Error ? err.message : 'Failed to save recipe'),
  });

  if (!selectedRestaurantId || !selectedBranchId) {
    return (
      <EmptyState
        title="Select a branch"
        description="Choose a branch to configure dish recipes and ingredient costing."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Recipes & Ingredient Costing"
        subtitle="Calculate exact dish costs from branch ingredient prices and quantities."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setFormErr(null);
                setDishOpen(true);
              }}
            >
              Add Dish
            </Button>
            <Button
              size="sm"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setFormErr(null);
                setRecipeOpen(true);
              }}
            >
              Configure Recipe
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <SkeletonBlock rows={4} />
      ) : error ? (
        <AlertBanner tone="error">{(error as Error).message}</AlertBanner>
      ) : !recipes || recipes.length === 0 ? (
        <EmptyState
          title="No recipes configured"
          description="Add a dish and link inventory ingredients to calculate recipe cost and gross margin."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {recipes.map((r) => (
            <Card key={r.id} className="space-y-2.5">
              <div className="flex items-start justify-between gap-2 border-b border-base-300 pb-2">
                <div>
                  <div className="font-semibold text-base-content">{r.dishName}</div>
                  <div className="text-xs text-base-content/70">
                    {r.categoryName} · Selling ₹{r.sellingPrice}
                  </div>
                </div>
                <Badge tone="accent">Margin {r.grossMarginPercent}%</Badge>
              </div>
              <div className="text-xs text-base-content tabular-nums">
                Cost/Portion: <strong>₹{r.costPerPortion}</strong> (Yield: {r.yieldPortions})
              </div>
              <ul className="space-y-1 text-xs text-base-content/70">
                {r.ingredients.map((ing) => (
                  <li key={ing.id} className="flex justify-between">
                    <span>
                      {ing.inventoryItemName}: {ing.quantityRequired} {ing.unit}
                    </span>
                    <span className="tabular-nums">₹{ing.ingredientCost}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dishOpen} onClose={() => setDishOpen(false)} title="Add Menu Dish">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            dishMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <TextField
            label="Dish Name"
            placeholder="Egg Bhurji"
            value={dishForm.name}
            onChange={(e) => setDishForm((s) => ({ ...s, name: e.target.value }))}
            required
          />
          <TextField
            label="Category"
            value={dishForm.categoryName}
            onChange={(e) =>
              setDishForm((s) => ({ ...s, categoryName: e.target.value }))
            }
            required
          />
          <TextField
            label="Selling Price (₹)"
            type="number"
            step="0.01"
            value={dishForm.sellingPrice}
            onChange={(e) =>
              setDishForm((s) => ({ ...s, sellingPrice: e.target.value }))
            }
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setDishOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={dishMutation.isPending}>
              Save Dish
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={recipeOpen}
        onClose={() => setRecipeOpen(false)}
        title="Configure Dish Recipe"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            recipeMutation.mutate();
          }}
          className="space-y-3"
        >
          {formErr ? <AlertBanner tone="error">{formErr}</AlertBanner> : null}
          <SelectField
            label="Dish"
            value={recipeForm.menuItemId}
            onChange={(e) =>
              setRecipeForm((s) => ({ ...s, menuItemId: e.target.value }))
            }
            required
          >
            <option value="">Select dish...</option>
            {dishes?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} (₹{d.sellingPrice})
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Primary Ingredient"
            value={recipeForm.inventoryItemId}
            onChange={(e) =>
              setRecipeForm((s) => ({ ...s, inventoryItemId: e.target.value }))
            }
            required
          >
            <option value="">Select inventory item...</option>
            {invPayload?.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.unit})
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-3 gap-3">
            <TextField
              label="Quantity"
              type="number"
              step="0.001"
              value={recipeForm.quantityRequired}
              onChange={(e) =>
                setRecipeForm((s) => ({ ...s, quantityRequired: e.target.value }))
              }
              required
            />
            <SelectField
              label="Unit"
              value={recipeForm.unit}
              onChange={(e) =>
                setRecipeForm((s) => ({
                  ...s,
                  unit: e.target.value as InventoryUnit,
                }))
              }
            >
              {INVENTORY_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Yield Portions"
              type="number"
              min="1"
              value={recipeForm.yieldPortions}
              onChange={(e) =>
                setRecipeForm((s) => ({ ...s, yieldPortions: e.target.value }))
              }
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRecipeOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={recipeMutation.isPending}>
              Save Recipe
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
