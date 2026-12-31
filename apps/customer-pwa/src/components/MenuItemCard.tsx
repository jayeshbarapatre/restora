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
    dotClass: 'bg-emerald-600',
    borderClass: 'border-emerald-600',
  },
  EGG: {
    label: 'Egg',
    dotClass: 'bg-amber-500',
    borderClass: 'border-amber-500',
  },
  NON_VEG: {
    label: 'Non-Veg',
    dotClass: 'bg-rose-600',
    borderClass: 'border-rose-600',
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
    <article className="flex gap-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <span
              className={`inline-flex h-4 w-4 items-center justify-center rounded-sm border ${badge.borderClass}`}
              title={badge.label}
              aria-label={badge.label}
            >
              <span className={`h-2 w-2 rounded-full ${badge.dotClass}`} />
            </span>
            <span className="text-xs font-medium uppercase tracking-wide text-stone-500">
              {item.categoryName}
            </span>
          </div>
          <h3 className="text-base font-semibold leading-snug text-zinc-900">
            {item.name}
          </h3>
          {item.description && (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-500">
              {item.description}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="tabular-nums text-base font-bold text-zinc-900">
            ₹{Number(item.price).toFixed(2)}
          </span>

          {quantity === 0 ? (
            <button
              type="button"
              onClick={onAdd}
              className="inline-flex min-h-[44px] min-w-[88px] items-center justify-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3.5 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-100 active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          ) : (
            <div className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-600 text-white shadow-sm">
              <button
                type="button"
                aria-label={`Decrease quantity of ${item.name}`}
                onClick={() => onUpdateQty(quantity - 1)}
                className="flex h-[44px] w-[40px] items-center justify-center rounded-l-xl hover:bg-brand-700"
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
                className="flex h-[44px] w-[40px] items-center justify-center rounded-r-xl hover:bg-brand-700"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-stone-100">
        {item.imageUrl ? (
          <img
            src={item.imageUrl}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-stone-400">
            <Utensils className="h-7 w-7" />
          </div>
        )}
      </div>
    </article>
  );
}
