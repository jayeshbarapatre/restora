import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Download,
  MapPin,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
} from 'lucide-react';
import { CheckoutDrawer } from '../components/CheckoutDrawer';
import { MenuItemCard } from '../components/MenuItemCard';
import { fetchPublicMenu, fetchPublicRestaurant } from '../lib/api';
import { CartProvider, useCart } from '../lib/cart';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function RestaurantMenuInner({ restaurantSlug }: { restaurantSlug: string }) {
  const navigate = useNavigate();
  const { itemCount, subtotal, getQuantity, addItem, updateQuantity } = useCart();

  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(
    null
  );

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const restaurantQuery = useQuery({
    queryKey: ['public-restaurant', restaurantSlug],
    queryFn: () => fetchPublicRestaurant(restaurantSlug),
  });

  const menuQuery = useQuery({
    queryKey: ['public-menu', restaurantSlug],
    queryFn: () => fetchPublicMenu(restaurantSlug),
    enabled: Boolean(restaurantQuery.data),
  });

  const filteredItems = useMemo(() => {
    const items = menuQuery.data?.items ?? [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== 'ALL' && item.categoryName !== selectedCategory) {
        return false;
      }
      if (q) {
        return (
          item.name.toLowerCase().includes(q) ||
          (item.description ?? '').toLowerCase().includes(q) ||
          item.categoryName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [menuQuery.data?.items, selectedCategory, searchQuery]);

  if (restaurantQuery.isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-8">
        <div className="h-32 animate-pulse rounded-3xl bg-stone-200" />
        <div className="h-12 animate-pulse rounded-2xl bg-stone-200" />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="h-32 animate-pulse rounded-2xl bg-stone-200" />
          <div className="h-32 animate-pulse rounded-2xl bg-stone-200" />
        </div>
      </div>
    );
  }

  if (restaurantQuery.isError || !restaurantQuery.data) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <Store className="mx-auto h-12 w-12 text-stone-400" />
        <h1 className="mt-4 text-xl font-bold text-zinc-900">
          Restaurant Unavailable
        </h1>
        <p className="mt-2 text-sm text-zinc-600">
          {restaurantQuery.error instanceof Error
            ? restaurantQuery.error.message
            : 'This restaurant link is invalid or inactive.'}
        </p>
      </div>
    );
  }

  const restaurant = restaurantQuery.data;

  return (
    <div className="min-h-screen bg-stone-50 pb-28">
      {/* Editorial Restaurant Hero */}
      <header className="bg-gradient-to-br from-brand-900 via-brand-700 to-brand-600 px-4 pb-6 pt-6 text-white shadow-md">
        <div className="mx-auto max-w-3xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur-xs">
                <Sparkles className="h-3.5 w-3.5" />
                Direct Online Ordering · Zero Commission
              </div>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">
                {restaurant.name}
              </h1>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-brand-100 sm:text-sm">
                <MapPin className="h-4 w-4 shrink-0" />
                {restaurant.activeBranchesCount} active{' '}
                {restaurant.activeBranchesCount === 1 ? 'branch' : 'branches'} accepting
                online orders
              </p>
            </div>

            {installPrompt && (
              <button
                type="button"
                onClick={async () => {
                  await installPrompt.prompt();
                  setInstallPrompt(null);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-bold text-brand-700 shadow-sm hover:bg-brand-50"
              >
                <Download className="h-3.5 w-3.5" />
                Install App
              </button>
            )}
          </div>

          {/* Search Bar */}
          <div className="relative mt-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search dishes, categories..."
              aria-label="Search menu"
              className="w-full rounded-2xl border-0 bg-white py-3 pl-10 pr-4 text-sm text-zinc-900 shadow-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
          </div>
        </div>
      </header>

      {/* Sticky Category Filter Bar */}
      <nav
        aria-label="Menu categories"
        className="sticky top-0 z-20 border-b border-stone-200 bg-stone-50/95 backdrop-blur-xs"
      >
        <div className="no-scrollbar mx-auto flex max-w-3xl gap-2 overflow-x-auto px-4 py-3">
          <button
            type="button"
            onClick={() => setSelectedCategory('ALL')}
            className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
              selectedCategory === 'ALL'
                ? 'bg-zinc-900 text-white'
                : 'border border-stone-300 bg-white text-zinc-700 hover:bg-stone-100'
            }`}
          >
            All ({menuQuery.data?.items.length ?? 0})
          </button>
          {(menuQuery.data?.categories ?? []).map((cat) => (
            <button
              key={cat.name}
              type="button"
              onClick={() => setSelectedCategory(cat.name)}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                selectedCategory === cat.name
                  ? 'bg-zinc-900 text-white'
                  : 'border border-stone-300 bg-white text-zinc-700 hover:bg-stone-100'
              }`}
            >
              {cat.name} ({cat.itemCount})
            </button>
          ))}
        </div>
      </nav>

      {/* Menu Grid */}
      <main className="mx-auto max-w-3xl px-4 py-5">
        {menuQuery.isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="h-32 animate-pulse rounded-2xl bg-stone-200" />
            <div className="h-32 animate-pulse rounded-2xl bg-stone-200" />
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
            <p className="text-sm font-medium text-zinc-700">
              No dishes matched your filter.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {filteredItems.map((item) => (
              <MenuItemCard
                key={item.id}
                item={item}
                quantity={getQuantity(item.id)}
                onAdd={() => addItem(item)}
                onUpdateQty={(qty) => updateQuantity(item.id, qty)}
              />
            ))}
          </div>
        )}
      </main>

      {/* Sticky Bottom Cart Bar */}
      {itemCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur-xs">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-zinc-500">
                  {itemCount} {itemCount === 1 ? 'item' : 'items'} in cart
                </p>
                <p className="tabular-nums text-base font-extrabold text-zinc-900">
                  ₹{subtotal.toFixed(2)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
              className="min-h-[44px] rounded-2xl bg-brand-600 px-5 text-sm font-bold text-white shadow-sm hover:bg-brand-700"
            >
              Checkout →
            </button>
          </div>
        </div>
      )}

      <CheckoutDrawer
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        restaurant={restaurant}
        onOrderCreated={(trackingToken) => {
          setCheckoutOpen(false);
          navigate(`/${restaurantSlug}/track/${trackingToken}`);
        }}
      />
    </div>
  );
}

export function RestaurantMenuPage() {
  const { restaurantSlug = '' } = useParams();
  return (
    <CartProvider restaurantSlug={restaurantSlug}>
      <RestaurantMenuInner restaurantSlug={restaurantSlug} />
    </CartProvider>
  );
}
