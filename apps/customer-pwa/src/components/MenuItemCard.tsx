import type { PublicMenuItem } from '@restora/shared-types';
import { Minus, Plus, Utensils } from 'lucide-react';

interface MenuItemCardProps {
  item: PublicMenuItem;
  quantity: number;
  onAdd: () => void;
  onUpdateQty: (nextQty: number) => void;
}

const FOOD_TYPE_BADGE: Record<
  PublicMenuItem['foodType'],
  { label: string; dotClass: string; borderClass: string }
> = {
  VEG: {
    label: 'Veg',
    dotClass: 'bg-success',
    borderClass: 'border-success',
  },
  EGG: {
    label: 'Egg',
    dotClass: 'bg-warning',
    borderClass: 'border-warning',
  },
  NON_VEG: {
    label: 'Non-Veg',
    dotClass: 'bg-error',
    borderClass: 'border-error',
  },
};

export function MenuItemCard({
  item,
  quantity,
  onAdd,
  onUpdateQty,
}: MenuItemCardProps) {
  const badge = FOOD_TYPE_BADGE[item.foodType];

  return (
    <article className="card card-border flex-row gap-3 border-base-300 bg-base-100 p-3.5 transition-shadow hover:shadow-md">
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex h-4 w-4 items-center justify-center rounded-sm border ${badge.borderClass}`}
              title={badge.label}
              aria-label={badge.label}
            >
              <span className={`h-2 w-2 rounded-full ${badge.dotClass}`} />
            </span>
            <span className="text-xs font-medium uppercase tracking-wide text-base-content/70">
              {item.categoryName}
            </span>
            {item.onlyAtBranchName && (
              <span className="badge badge-soft badge-primary badge-sm">
                Only at {item.onlyAtBranchName}
              </span>
            )}
          </div>
          <h3 className="text-base font-semibold leading-snug text-base-content">
            {item.name}
          </h3>
          {item.description && (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-base-content/70">
              {item.description}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="tabular-nums text-base font-bold text-base-content">
            ₹{Number(item.price).toFixed(2)}
          </span>

          {quantity === 0 ? (
            <button
              type="button"
              onClick={onAdd}
              className="btn btn-primary min-h-[44px] min-w-[88px]"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          ) : (
            <div className="join items-center bg-primary text-primary-content rounded-field">
              <button
                type="button"
                aria-label={`Decrease quantity of ${item.name}`}
                onClick={() => onUpdateQty(quantity - 1)}
                className="btn btn-primary join-item h-[44px] w-[40px] px-0"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span
                className="tabular-nums min-w-[28px] text-center text-sm font-bold"
                data-testid={`qty-${item.id}`}
              >
                {quantity}
              </span>
              <button
                type="button"
                aria-label={`Increase quantity of ${item.name}`}
                onClick={() => onUpdateQty(quantity + 1)}
                className="btn btn-primary join-item h-[44px] w-[40px] px-0"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="h-24 w-24 shrink-0 overflow-hidden rounded-field bg-base-200">
        {item.imageUrl ? (
          <img
            src={item.imageUrl}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-base-content/50">
            <Utensils className="h-7 w-7" />
          </div>
        )}
      </div>
    </article>
  );
}
