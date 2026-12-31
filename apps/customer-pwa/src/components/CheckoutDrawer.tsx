import { useEffect, useMemo, useState } from 'react';
import type {
  DeliveryQuoteResult,
  PublicRestaurantInfo,
} from '@restora/shared-types';
import {
  CheckCircle2,
  Compass,
  Loader2,
  MapPin,
  ShieldCheck,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { fetchDeliveryQuote, placePublicOrder } from '../lib/api';
import { useCart } from '../lib/cart';

interface CheckoutDrawerProps {
  open: boolean;
  onClose: () => void;
  restaurant: PublicRestaurantInfo;
  onOrderCreated: (trackingToken: string) => void;
}

export function CheckoutDrawer({
  open,
  onClose,
  restaurant,
  onOrderCreated,
}: CheckoutDrawerProps) {
  const { items, subtotal, clearCart } = useCart();

  const [orderType, setOrderType] = useState<'DELIVERY' | 'PICKUP'>('DELIVERY');
  const [selectedPickupBranchId, setSelectedPickupBranchId] = useState<string>(
    restaurant.branches[0]?.id ?? ''
  );

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [city, setCity] = useState(restaurant.branches[0]?.city ?? '');
  const [stateName, setStateName] = useState(restaurant.branches[0]?.state ?? 'Gujarat');
  const [postalCode, setPostalCode] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [notes, setNotes] = useState('');
  const [isAdvanceOrder, setIsAdvanceOrder] = useState(false);
  const [scheduledForLocal, setScheduledForLocal] = useState('');

  const [quote, setQuote] = useState<DeliveryQuoteResult | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const idempotencyKey = useMemo(() => {
    const rand = Math.random().toString(36).slice(2, 10);
    return `pwa-${restaurant.slug}-${Date.now()}-${rand}`;
  }, [restaurant.slug, open]);

  useEffect(() => {
    if (orderType === 'PICKUP' && selectedPickupBranchId && open) {
      setQuoteLoading(true);
      setQuoteError(null);
      fetchDeliveryQuote(restaurant.slug, {
        orderType: 'PICKUP',
        branchId: selectedPickupBranchId,
        subtotalAmount: subtotal,
      })
        .then((res) => setQuote(res))
        .catch((err) =>
          setQuoteError(err instanceof Error ? err.message : 'Unable to quote pickup')
        )
        .finally(() => setQuoteLoading(false));
    }
  }, [orderType, selectedPickupBranchId, open, restaurant.slug, subtotal]);

  if (!open) return null;

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setQuoteError('Geolocation is not supported by this browser.');
      return;
    }
    setQuoteError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
      },
      () => {
        setQuoteError('Unable to read GPS location. Enter coordinates manually.');
      }
    );
  };

  const handleCheckDeliveryQuote = async () => {
    const lat = Number(latitude);
    const lon = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || latitude === '' || longitude === '') {
      setQuoteError('Enter valid latitude and longitude to calculate road distance.');
      return;
    }
    setQuoteLoading(true);
    setQuoteError(null);
    try {
      const result = await fetchDeliveryQuote(restaurant.slug, {
        orderType: 'DELIVERY',
        latitude: lat,
        longitude: lon,
        subtotalAmount: subtotal,
      });
      setQuote(result);
      if (!result.eligible) {
        setQuoteError(
          result.candidates[0]?.rejectionReason ||
            'Your address is outside the delivery radius of all active branches.'
        );
      }
    } catch (err) {
      setQuote(null);
      setQuoteError(
        err instanceof Error ? err.message : 'Unable to calculate delivery fee.'
      );
    } finally {
      setQuoteLoading(false);
    }
  };

  const deliveryFee = quote?.eligible && quote.selectedBranch
    ? Number(quote.selectedBranch.deliveryFeeAmount)
    : 0;
  const grandTotal = subtotal + deliveryFee;

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (items.length === 0) {
      setSubmitError('Your cart is empty.');
      return;
    }

    if (orderType === 'DELIVERY') {
      if (!quote?.eligible || !quote.selectedBranch) {
        setSubmitError('Please calculate an eligible delivery quote first.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const created = await placePublicOrder(restaurant.slug, idempotencyKey, {
        orderType,
        paymentMethod: 'UPI',
        branchId:
          orderType === 'PICKUP'
            ? selectedPickupBranchId
            : quote?.selectedBranch?.id,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        address:
          orderType === 'DELIVERY'
            ? {
                addressLine1: addressLine1.trim(),
                city: city.trim(),
                state: stateName.trim() || 'Gujarat',
                postalCode: postalCode.trim(),
                latitude: Number(latitude),
                longitude: Number(longitude),
              }
            : undefined,
        notes: notes.trim() || undefined,
        scheduledFor:
          isAdvanceOrder && scheduledForLocal
            ? new Date(scheduledForLocal).toISOString()
            : undefined,
        items: items.map((i) => ({
          menuItemId: i.menuItem.id,
          quantity: i.quantity,
        })),
      });

      clearCart();
      onOrderCreated(created.trackingToken);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to place order. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Checkout"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-zinc-900">Checkout</h2>
            <p className="text-xs text-zinc-500">{restaurant.name} · UPI Only</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-500 hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handlePlaceOrder}
          className="flex-1 space-y-5 overflow-y-auto px-5 py-4"
        >
          {/* Delivery vs Pickup */}
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-stone-100 p-1">
            <button
              type="button"
              onClick={() => {
                setOrderType('DELIVERY');
                setQuote(null);
                setQuoteError(null);
              }}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-all ${
                orderType === 'DELIVERY'
                  ? 'bg-white text-brand-700 shadow-sm'
                  : 'text-zinc-600'
              }`}
            >
              <Truck className="h-4 w-4" />
              Delivery
            </button>
            <button
              type="button"
              onClick={() => {
                setOrderType('PICKUP');
                setQuoteError(null);
              }}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-all ${
                orderType === 'PICKUP'
                  ? 'bg-white text-brand-700 shadow-sm'
                  : 'text-zinc-600'
              }`}
            >
              <Store className="h-4 w-4" />
              Self Pickup
            </button>
          </div>

          {/* Customer Contact */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Customer Details
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-zinc-700">
                  Full Name *
                </span>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Aarav Patel"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-zinc-700">
                  Phone Number *
                </span>
                <input
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="9876543210"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Address or Pickup Branch */}
          {orderType === 'DELIVERY' ? (
            <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
                  Delivery Address & Location
                </h3>
                <button
                  type="button"
                  onClick={handleUseCurrentLocation}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                >
                  <Compass className="h-3.5 w-3.5" />
                  Use GPS
                </button>
              </div>

              <input
                type="text"
                required
                value={addressLine1}
                onChange={(e) => setAddressLine1(e.target.value)}
                placeholder="House / Flat, Street, Landmark"
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
              />

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
                />
                <input
                  type="text"
                  required
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder="PIN Code"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="number"
                  step="any"
                  required
                  aria-label="Latitude"
                  value={latitude}
                  onChange={(e) => {
                    setLatitude(e.target.value);
                    setQuote(null);
                  }}
                  placeholder="Latitude (e.g. 23.0225)"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
                />
                <input
                  type="number"
                  step="any"
                  required
                  aria-label="Longitude"
                  value={longitude}
                  onChange={(e) => {
                    setLongitude(e.target.value);
                    setQuote(null);
                  }}
                  placeholder="Longitude (e.g. 72.5714)"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleCheckDeliveryQuote}
                disabled={quoteLoading}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-brand-600 bg-white px-4 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
              >
                {quoteLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MapPin className="h-4 w-4" />
                )}
                Find Nearest Branch & Delivery Fee
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Select Pickup Branch
                </span>
                <select
                  value={selectedPickupBranchId}
                  onChange={(e) => setSelectedPickupBranchId(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
                >
                  {restaurant.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} — {b.addressLine1}, {b.city}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {quoteError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              {quoteError}
            </div>
          )}

          {quote?.eligible && quote.selectedBranch && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-950">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>
                  Assigned Branch: {quote.selectedBranch.name} ({quote.selectedBranch.city})
                </span>
              </div>
              {quote.selectedBranch.distanceKm !== null && (
                <p className="mt-1 text-emerald-800">
                  Road distance: {quote.selectedBranch.distanceKm.toFixed(2)} km · Billable:{' '}
                  {quote.selectedBranch.billableKm} km
                </p>
              )}
            </div>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-700">
              Cooking / Delivery Instructions (optional)
            </span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Extra butter, call on arrival..."
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
            />
          </label>

          {/* Advance Order Scheduling */}
          <div className="space-y-2 rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-zinc-800">
              <input
                type="checkbox"
                checked={isAdvanceOrder}
                onChange={(e) => setIsAdvanceOrder(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 text-brand-600"
              />
              Schedule as Advance Order (future date &amp; time)
            </label>
            {isAdvanceOrder && (
              <input
                type="datetime-local"
                required
                aria-label="Scheduled delivery or pickup time"
                value={scheduledForLocal}
                onChange={(e) => setScheduledForLocal(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
              />
            )}
          </div>

          {/* Price Breakdown */}
          <div className="space-y-2 rounded-2xl border border-stone-200 bg-stone-50 p-4 text-sm">
            <div className="flex justify-between text-zinc-600">
              <span>Item Total</span>
              <span className="tabular-nums font-medium">₹{subtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-zinc-600">
              <span>Delivery Fee</span>
              <span className="tabular-nums font-medium">
                {orderType === 'PICKUP'
                  ? '₹0.00'
                  : quote?.eligible
                  ? `₹${deliveryFee.toFixed(2)}`
                  : 'Calculate above'}
              </span>
            </div>
            <div className="flex justify-between border-t border-stone-200 pt-2 text-base font-bold text-zinc-900">
              <span>Grand Total</span>
              <span className="tabular-nums">₹{grandTotal.toFixed(2)}</span>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Online orders accept <strong>UPI only</strong> (no Cash on Delivery). After
              placing your order, scan the branch UPI QR or tap Pay via UPI App.
            </span>
          </div>

          {submitError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              {submitError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 px-5 text-sm font-bold text-white shadow-md transition-colors hover:bg-brand-700 disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Place Order & Proceed to UPI (₹{grandTotal.toFixed(2)})
          </button>
        </form>
      </div>
    </div>
  );
}
