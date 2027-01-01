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
import { ThemePicker } from '../components/ThemePicker';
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
        <div className="h-32 skeleton" />
        <div className="h-12 skeleton" />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="h-32 skeleton" />
          <div className="h-32 skeleton" />
        </div>
      </div>
    );
  }

  if (restaurantQuery.isError || !restaurantQuery.data) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <Store className="mx-auto h-12 w-12 text-base-content/50" />
        <h1 className="mt-4 text-xl font-bold text-base-content">
          Restaurant Unavailable
        </h1>
        <p className="mt-2 text-sm text-base-content/70">
          {restaurantQuery.error instanceof Error
            ? restaurantQuery.error.message
            : 'This restaurant link is invalid or inactive.'}
        </p>
      </div>
    );
  }

  const restaurant = restaurantQuery.data;

  return (
    <div className="min-h-screen bg-base-200 pb-28">
      {/* Editorial Restaurant Hero */}
      <header className="border-b border-base-300 bg-base-100 px-4 pb-5 pt-4 sm:pb-6 sm:pt-6">
        <div className="mx-auto max-w-3xl">
          {/* Top Utility Row: Badge + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="badge badge-primary h-auto gap-1.5 whitespace-nowrap px-2.5 py-1 text-[11px] font-medium sm:text-xs">
              <Sparkles className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
              <span>Direct Ordering · Zero Commission</span>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <ThemePicker />
              {installPrompt && (
                <button
                  type="button"
                  onClick={async () => {
                    await installPrompt.prompt();
                    setInstallPrompt(null);
                  }}
                  className="btn btn-primary btn-sm"
                >
                  <Download className="h-3.5 w-3.5" />
                  Install App
                </button>
              )}
            </div>
          </div>

          {/* Restaurant Identity Row (Full Width) */}
          <div className="mt-3.5 flex items-center gap-3.5 sm:mt-4 sm:gap-4">
            {restaurant.logoUrl && (
              <img
                src={restaurant.logoUrl}
                alt={`${restaurant.name} logo`}
                className="h-14 w-14 shrink-0 rounded-2xl border border-base-300 bg-base-200 object-cover shadow-sm sm:h-16 sm:w-16"
              />
            )}
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
                {restaurant.name}
              </h1>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-base-content/70 sm:text-sm">
                <MapPin className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                <span>
                  {restaurant.activeBranchesCount} active{' '}
                  {restaurant.activeBranchesCount === 1 ? 'branch' : 'branches'} accepting
                  online orders
                </span>
              </p>
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative mt-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-base-content/60" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search dishes, categories..."
              aria-label="Search menu"
              className="input input-lg w-full pl-10 text-base"
            />
          </div>
        </div>
      </header>

      {/* Sticky Category Filter Bar */}
      <nav
        aria-label="Menu categories"
        className="sticky top-0 z-20 border-b border-base-300 bg-base-200"
      >
        <div className="no-scrollbar mx-auto flex max-w-3xl gap-2 overflow-x-auto px-4 py-3">
          <button
            type="button"
            onClick={() => setSelectedCategory('ALL')}
            className={`btn btn-sm shrink-0 ${
              selectedCategory === 'ALL'
                ? 'btn-primary'
                : 'btn-soft'
            }`}
          >
            All ({menuQuery.data?.items.length ?? 0})
          </button>
          {(menuQuery.data?.categories ?? []).map((cat) => (
            <button
              key={cat.name}
              type="button"
              onClick={() => setSelectedCategory(cat.name)}
              className={`btn btn-sm shrink-0 ${
                selectedCategory === cat.name
                  ? 'btn-primary'
                  : 'btn-soft'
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
            <div className="h-32 skeleton" />
            <div className="h-32 skeleton" />
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-box border border-base-300 bg-base-100 p-8 text-center">
            <p className="text-sm font-medium text-base-content">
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
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-base-300 bg-base-100 px-4 py-3 shadow-lg">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-field bg-primary text-primary-content">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-base-content/70">
                  {itemCount} {itemCount === 1 ? 'item' : 'items'} in cart
                </p>
                <p className="tabular-nums text-base font-extrabold text-base-content">
                  ₹{subtotal.toFixed(2)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
              className="btn btn-primary min-h-[44px]"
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
