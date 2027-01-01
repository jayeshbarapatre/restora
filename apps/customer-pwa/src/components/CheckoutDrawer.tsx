import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  DeliveryQuoteResult,
  PublicMenuResponse,
  PublicRestaurantInfo,
} from '@restora/shared-types';
import {
  CheckCircle2,
  Compass,
  Map as MapIcon,
  MapPin,
  ShieldCheck,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { LocationMapPicker } from './LocationMapPicker';
import { fetchDeliveryQuote, fetchPublicMenu, placePublicOrder } from '../lib/api';
import { useCart, type CartItem } from '../lib/cart';

/** Reprices the cart with one branch's menu. Items missing from that menu are unavailable there. */
function priceCartForBranch(items: CartItem[], menu: PublicMenuResponse) {
  const prices = new Map(menu.items.map((m) => [m.id, m.price]));
  const unavailable = items.filter((i) => !prices.has(i.menuItem.id));
  const repriced = items.flatMap((i) => {
    const price = prices.get(i.menuItem.id);
    return price !== undefined && Number(price) !== Number(i.menuItem.price)
      ? [{ item: i.menuItem, price }]
      : [];
  });
  const subtotal = items.reduce(
    (sum, i) => sum + Number(prices.get(i.menuItem.id) ?? 0) * i.quantity,
    0
  );
  return { unavailable, repriced, subtotal };
}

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
  const { items, subtotal: menuSubtotal, updateQuantity, clearCart } = useCart();

  const [orderType, setOrderType] = useState<'DELIVERY' | 'PICKUP'>('DELIVERY');
  const [selectedPickupBranchId, setSelectedPickupBranchId] = useState<string>(
    restaurant.branches[0]?.id ?? ''
  );

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderingForSomeoneElse, setOrderingForSomeoneElse] = useState(false);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState(restaurant.branches[0]?.city ?? '');
  const [stateName, setStateName] = useState(restaurant.branches[0]?.state ?? 'Gujarat');
  const [postalCode, setPostalCode] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [gpsPinned, setGpsPinned] = useState(false);
  const [showMap, setShowMap] = useState(false);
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
        subtotalAmount: menuSubtotal,
      })
        .then((res) => setQuote(res))
        .catch((err) =>
          setQuoteError(err instanceof Error ? err.message : 'Unable to quote pickup')
        )
        .finally(() => setQuoteLoading(false));
    }
  }, [orderType, selectedPickupBranchId, open, restaurant.slug, menuSubtotal]);

  // The branch that will receive the order decides prices and availability
  const orderBranchId =
    orderType === 'PICKUP'
      ? selectedPickupBranchId || undefined
      : quote?.eligible
        ? quote.selectedBranch?.id
        : undefined;
  const branchName = restaurant.branches.find((b) => b.id === orderBranchId)?.name;
  const branchMenuQuery = useQuery({
    queryKey: ['public-menu', restaurant.slug, orderBranchId],
    queryFn: () => fetchPublicMenu(restaurant.slug, orderBranchId),
    enabled: open && Boolean(orderBranchId),
    staleTime: 0,
  });

  const branchCart =
    orderBranchId && branchMenuQuery.data
      ? priceCartForBranch(items, branchMenuQuery.data)
      : null;
  const subtotal = branchCart?.subtotal ?? menuSubtotal;

  const geocodeAddress = async (
    line1: string,
    cityName: string,
    pin: string
  ): Promise<{ lat: number; lon: number } | null> => {
    const queries = [
      [line1.trim(), cityName.trim(), pin.trim(), 'India'].filter(Boolean).join(', '),
      [cityName.trim(), pin.trim(), 'India'].filter(Boolean).join(', '),
    ];
    for (const q of queries) {
      if (!q) continue;
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
          { headers: { Accept: 'application/json' } }
        );
        if (!res.ok) continue;
        const rows = (await res.json()) as Array<{ lat?: string; lon?: string }>;
        if (rows[0]?.lat && rows[0]?.lon) {
          const lat = Number(rows[0].lat);
          const lon = Number(rows[0].lon);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            return { lat, lon };
          }
        }
      } catch {
        // try fallback query
      }
    }
    return null;
  };

  const runDeliveryQuote = async (lat: number, lon: number) => {
    setQuoteLoading(true);
    setQuoteError(null);
    try {
      const result = await fetchDeliveryQuote(restaurant.slug, {
        orderType: 'DELIVERY',
        latitude: lat,
        longitude: lon,
        subtotalAmount: menuSubtotal,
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

  const reverseGeocodeCoords = async (lat: number, lon: number) => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        address?: {
          house_number?: string;
          road?: string;
          neighbourhood?: string;
          suburb?: string;
          city?: string;
          town?: string;
          village?: string;
          state?: string;
          postcode?: string;
        };
      };
      const a = data.address;
      if (!a) return;
      const streetParts = [a.house_number, a.road, a.neighbourhood || a.suburb].filter(Boolean);
      if (!addressLine1.trim() && streetParts.length > 0) {
        setAddressLine1(streetParts.join(', '));
      }
      const detectedCity = a.city || a.town || a.village;
      if (detectedCity) setCity(detectedCity);
      if (a.state) setStateName(a.state);
      if (a.postcode) setPostalCode(a.postcode);
    } catch {
      // keep existing manual address fields if reverse lookup fails
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setQuoteError('Geolocation is not supported by this browser.');
      return;
    }
    setQuoteError(null);
    setQuoteLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lon = Number(pos.coords.longitude.toFixed(6));
        setLatitude(String(lat));
        setLongitude(String(lon));
        setGpsPinned(true);
        void reverseGeocodeCoords(lat, lon);
        void runDeliveryQuote(lat, lon);
      },
      () => {
        setQuoteLoading(false);
        setQuoteError(
          'Unable to read GPS location. Please enter your street, city, and PIN code below.'
        );
      }
    );
  };

  const handleCheckDeliveryQuote = async (): Promise<boolean> => {
    let lat = Number(latitude);
    let lon = Number(longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lon) || latitude === '' || longitude === '') {
      if (city.trim().length < 2 && postalCode.trim().length < 4) {
        setQuoteError('Please enter your address, city, and PIN code—or tap Use Live GPS.');
        return false;
      }
      setQuoteLoading(true);
      setQuoteError(null);
      const coords = await geocodeAddress(addressLine1, city, postalCode);
      if (!coords) {
        setQuoteLoading(false);
        setQuoteError(
          'Could not locate this address automatically. Please tap "Use Live GPS" or "Pick on Map".'
        );
        return false;
      }
      lat = coords.lat;
      lon = coords.lon;
      setLatitude(String(lat));
      setLongitude(String(lon));
    }

    await runDeliveryQuote(lat, lon);
    return true;
  };

  useEffect(() => {
    if (
      !open ||
      orderType !== 'DELIVERY' ||
      gpsPinned ||
      quote ||
      quoteLoading ||
      addressLine1.trim().length < 4 ||
      city.trim().length < 2 ||
      postalCode.trim().length < 6
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void handleCheckDeliveryQuote();
    }, 700);
    return () => clearTimeout(timer);
  }, [open, orderType, gpsPinned, quote, quoteLoading, addressLine1, city, postalCode]);

  if (!open) return null;

  const deliveryFee = orderType === 'DELIVERY' && quote?.eligible && quote.selectedBranch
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

    // Same limits as the API, so the customer is told which field to correct
    const fieldError =
      customerName.trim().length < 2
        ? 'Please enter your full name.'
        : !/^\+?[0-9]{10,15}$/.test(customerPhone.trim())
          ? 'Please enter a valid phone number: at least 10 digits, without spaces.'
          : orderingForSomeoneElse && recipientName.trim().length < 2
            ? "Please enter the recipient's full name."
            : orderingForSomeoneElse && !/^\+?[0-9]{10,15}$/.test(recipientPhone.trim())
              ? 'Please enter a valid 10-digit recipient phone number.'
              : orderType === 'PICKUP'
                ? null
                : addressLine1.trim().length < 4
                  ? 'Please enter the full address (house/flat number and street).'
                  : city.trim().length < 2
                    ? 'Please enter the city.'
                    : postalCode.trim().length < 4
                      ? 'Please enter a valid PIN code.'
                      : null;
    if (fieldError) {
      setSubmitError(fieldError);
      return;
    }

    if (orderType === 'DELIVERY') {
      if (!quote?.eligible || !quote.selectedBranch) {
        const quoted = await handleCheckDeliveryQuote();
        if (quoted) {
          setSubmitError('Delivery fee calculated—review the total above and tap Place Order to confirm.');
        }
        return;
      }
    }

    setSubmitting(true);
    try {
      // Check the branch menu once more, so the customer never pays a total they have not seen
      const latest = await branchMenuQuery.refetch();
      if (!latest.data || latest.isError) {
        setSubmitError('Unable to confirm prices for this branch. Please try again.');
        return;
      }
      const latestCart = priceCartForBranch(items, latest.data);
      if (latestCart.unavailable.length > 0) {
        setSubmitError('Please remove the unavailable items before placing your order.');
        return;
      }
      if (latestCart.subtotal.toFixed(2) !== subtotal.toFixed(2)) {
        setSubmitError('Prices for this branch were just updated. Please check the new total.');
        return;
      }

      const combinedNotes = [
        orderingForSomeoneElse
          ? `Order for someone else — Recipient: ${recipientName.trim()} (${recipientPhone.trim()})`
          : '',
        notes.trim(),
      ]
        .filter(Boolean)
        .join(' | ');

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
                addressLine2: addressLine2.trim() || undefined,
                landmark: landmark.trim() || undefined,
                city: city.trim(),
                state: stateName.trim() || 'Gujarat',
                postalCode: postalCode.trim(),
                latitude: Number(latitude),
                longitude: Number(longitude),
              }
            : undefined,
        notes: combinedNotes || undefined,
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
      className="modal modal-open modal-bottom sm:modal-middle"
      role="dialog"
      aria-modal="true"
      aria-label="Checkout"
    >
      <div className="modal-box flex max-h-[92vh] flex-col overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-base-300 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-base-content">Checkout</h2>
            <p className="text-xs text-base-content/70">{restaurant.name} · UPI Only</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="btn btn-circle btn-ghost"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handlePlaceOrder}
          className="flex-1 space-y-5 overflow-y-auto px-5 py-4"
        >
          {/* Delivery vs Pickup */}
          <div className="tabs tabs-box grid grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setOrderType('DELIVERY');
                setQuote(null);
                setQuoteError(null);
              }}
              className={`tab min-h-[44px] gap-2 font-semibold ${
                orderType === 'DELIVERY'
                  ? 'tab-active'
                  : ''
              }`}
            >
              <Truck className="h-4 w-4" />
              Delivery
            </button>
            <button
              type="button"
              onClick={() => {
                setOrderType('PICKUP');
                setQuote(null);
                setQuoteError(null);
              }}
              className={`tab min-h-[44px] gap-2 font-semibold ${
                orderType === 'PICKUP'
                  ? 'tab-active'
                  : ''
              }`}
            >
              <Store className="h-4 w-4" />
              Self Pickup
            </button>
          </div>

          {/* Customer Contact */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-base-content/70">
              Your Contact Details
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-base-content">
                  Your Name *
                </span>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Aarav Patel"
                  className="input w-full"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-base-content">
                  Your Phone *
                </span>
                <input
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="9876543210"
                  className="input w-full"
                />
              </label>
            </div>

            {orderType === 'DELIVERY' && (
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-base-300 bg-base-200/70 px-3 py-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={orderingForSomeoneElse}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setOrderingForSomeoneElse(checked);
                    if (checked && gpsPinned) {
                      setGpsPinned(false);
                      setLatitude('');
                      setLongitude('');
                      setQuote(null);
                    }
                  }}
                  className="checkbox checkbox-primary checkbox-sm"
                />
                <span>Ordering for someone else? (Enter their name, phone & address)</span>
              </label>
            )}

            {orderType === 'DELIVERY' && orderingForSomeoneElse && (
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-base-content">
                    Recipient Name *
                  </span>
                  <input
                    type="text"
                    required
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Who will receive the order?"
                    className="input w-full"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-base-content">
                    Recipient Phone *
                  </span>
                  <input
                    type="tel"
                    required
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    placeholder="Recipient 10-digit mobile"
                    className="input w-full"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Address or Pickup Branch */}
          {orderType === 'DELIVERY' ? (
            <div className="space-y-3 rounded-box border border-base-300 bg-base-200 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-base-content/70">
                  {orderingForSomeoneElse ? "Recipient's Delivery Address" : 'Delivery Address'}
                </h3>
                <div className="flex items-center gap-1.5">
                  {gpsPinned && (
                    <button
                      type="button"
                      onClick={() => {
                        setGpsPinned(false);
                        setLatitude('');
                        setLongitude('');
                        setQuote(null);
                      }}
                      className="badge badge-success badge-sm cursor-pointer gap-1"
                    >
                      GPS Pinned ×
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMap((v) => !v)}
                    className="btn btn-ghost btn-xs"
                  >
                    <MapIcon className="h-3.5 w-3.5" />
                    {showMap ? 'Hide Map' : 'Pick on Map'}
                  </button>
                  <button
                    type="button"
                    onClick={handleUseCurrentLocation}
                    className="btn btn-ghost btn-xs"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    Use Live GPS
                  </button>
                </div>
              </div>

              {showMap && (
                <LocationMapPicker
                  latitude={
                    Number.isFinite(Number(latitude)) && latitude !== ''
                      ? Number(latitude)
                      : Number(restaurant.branches[0]?.latitude ?? 23.0225)
                  }
                  longitude={
                    Number.isFinite(Number(longitude)) && longitude !== ''
                      ? Number(longitude)
                      : Number(restaurant.branches[0]?.longitude ?? 72.5714)
                  }
                  onSelectLocation={(lat, lon) => {
                    setLatitude(String(lat));
                    setLongitude(String(lon));
                    setGpsPinned(true);
                    void reverseGeocodeCoords(lat, lon);
                    void runDeliveryQuote(lat, lon);
                  }}
                />
              )}

              <input
                type="text"
                required
                value={addressLine1}
                onChange={(e) => {
                  setAddressLine1(e.target.value);
                  if (!gpsPinned) {
                    setLatitude('');
                    setLongitude('');
                    setQuote(null);
                  }
                }}
                placeholder="House / Flat No., Building, Street"
                className="input w-full"
              />

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  value={addressLine2}
                  onChange={(e) => setAddressLine2(e.target.value)}
                  placeholder="Floor / Society / Area (optional)"
                  className="input w-full"
                />
                <input
                  type="text"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="Nearby Landmark (optional)"
                  className="input w-full"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => {
                    setCity(e.target.value);
                    if (!gpsPinned) {
                      setLatitude('');
                      setLongitude('');
                      setQuote(null);
                    }
                  }}
                  placeholder="City"
                  className="input w-full"
                />
                <input
                  type="text"
                  required
                  value={stateName}
                  onChange={(e) => {
                    setStateName(e.target.value);
                    if (!gpsPinned) {
                      setLatitude('');
                      setLongitude('');
                      setQuote(null);
                    }
                  }}
                  placeholder="State"
                  className="input w-full"
                />
                <input
                  type="text"
                  required
                  value={postalCode}
                  onChange={(e) => {
                    setPostalCode(e.target.value);
                    if (!gpsPinned) {
                      setLatitude('');
                      setLongitude('');
                      setQuote(null);
                    }
                  }}
                  placeholder="PIN Code"
                  className="input col-span-2 w-full sm:col-span-1"
                />
              </div>

              <button
                type="button"
                onClick={handleCheckDeliveryQuote}
                disabled={quoteLoading}
                className="btn btn-outline btn-primary min-h-[44px] w-full"
              >
                {quoteLoading ? (
                  <span className="loading loading-spinner loading-sm" />
                ) : (
                  <MapPin className="h-4 w-4" />
                )}
                Find Nearest Branch & Delivery Fee
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-base-content/70">
                  Select Pickup Branch
                </span>
                <select
                  value={selectedPickupBranchId}
                  onChange={(e) => setSelectedPickupBranchId(e.target.value)}
                  className="select w-full"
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
              className="alert alert-error px-3.5 py-2.5 text-xs font-medium"
            >
              {quoteError}
            </div>
          )}

          {quote?.eligible && quote.selectedBranch && (
            <div className="alert alert-success block p-3.5 text-xs">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  Assigned Branch: {quote.selectedBranch.name} ({quote.selectedBranch.city})
                </span>
              </div>
              {quote.selectedBranch.distanceKm !== null && (
                <p className="mt-1">
                  Road distance: {quote.selectedBranch.distanceKm.toFixed(2)} km · Billable:{' '}
                  {quote.selectedBranch.billableKm} km
                </p>
              )}
            </div>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-base-content">
              Cooking / Delivery Instructions (optional)
            </span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Extra butter, call on arrival..."
              className="input w-full"
            />
          </label>

          {/* Advance Order Scheduling */}
          <div className="space-y-2 rounded-box border border-base-300 bg-base-200 p-3.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-base-content">
              <input
                type="checkbox"
                checked={isAdvanceOrder}
                onChange={(e) => setIsAdvanceOrder(e.target.checked)}
                className="checkbox checkbox-primary checkbox-sm"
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
                className="input w-full"
              />
            )}
          </div>

          {branchCart && branchCart.unavailable.length > 0 && (
            <div role="alert" className="alert alert-warning alert-soft block p-3.5 text-xs">
              <p className="font-semibold text-base-content">
                Not available at {branchName}. Remove to continue:
              </p>
              <ul className="mt-2 space-y-2">
                {branchCart.unavailable.map(({ menuItem }) => (
                  <li key={menuItem.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 break-words text-base-content">{menuItem.name}</span>
                    <button
                      type="button"
                      onClick={() => updateQuantity(menuItem.id, 0)}
                      aria-label={`Remove ${menuItem.name}`}
                      className="btn btn-outline btn-sm shrink-0"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {branchCart && branchCart.repriced.length > 0 && (
            <div role="status" className="alert alert-info alert-soft block p-3.5 text-xs">
              <p className="font-semibold text-base-content">Prices at {branchName}</p>
              <ul className="mt-1 space-y-1">
                {branchCart.repriced.map(({ item, price }) => (
                  <li key={item.id} className="flex justify-between gap-3 text-base-content">
                    <span className="min-w-0 break-words">{item.name}</span>
                    <span className="shrink-0 tabular-nums">
                      <s className="opacity-70">₹{item.price}</s> ₹{price}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Price Breakdown */}
          <div className="space-y-2 rounded-box border border-base-300 bg-base-200 p-4 text-sm">
            <div className="flex justify-between text-base-content/70">
              <span>Item Total</span>
              <span className="tabular-nums font-medium">₹{subtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-base-content/70">
              <span>Delivery Fee</span>
              <span className="tabular-nums font-medium">
                {orderType === 'PICKUP'
                  ? '₹0.00'
                  : quote?.eligible
                  ? `₹${deliveryFee.toFixed(2)}`
                  : 'Calculate above'}
              </span>
            </div>
            <div className="flex justify-between border-t border-base-300 pt-2 text-base font-bold text-base-content">
              <span>Grand Total</span>
              <span className="tabular-nums">₹{grandTotal.toFixed(2)}</span>
            </div>
          </div>

          <div className="alert alert-warning alert-soft items-start px-3 py-2.5 text-xs">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="text-base-content">
              Online orders accept <strong>UPI only</strong> (no Cash on Delivery). After
              placing your order, scan the branch UPI QR or tap Pay via UPI App.
            </span>
          </div>

          {submitError && (
            <div
              role="alert"
              className="alert alert-error px-3.5 py-2.5 text-xs font-medium"
            >
              {submitError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || Boolean(branchCart?.unavailable.length)}
            className="btn btn-primary btn-lg h-auto min-h-12 w-full py-2 text-base"
          >
            {submitting && <span className="loading loading-spinner loading-sm" />}
            Place Order & Proceed to UPI (₹{grandTotal.toFixed(2)})
          </button>
        </form>
      </div>
    </div>
  );
}
