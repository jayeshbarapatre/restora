import type {
  DeliveryQuoteResult,
  PublicMenuResponse,
  PublicOrderCreated,
  PublicOrderTracking,
  PublicRestaurantInfo,
  UpiClaimPayload,
} from '@restora/shared-types';

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  error?: {
    code: string;
    message: string;
  };
}

const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 4 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(`${API_ORIGIN}${path}`, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers ?? {}),
        },
      });

      if (
        method === 'GET' &&
        (response.status === 502 || response.status === 503 || response.status === 504) &&
        attempt < maxAttempts
      ) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }

      const json = (await response.json()) as ApiEnvelope<T>;
      if (!response.ok || !json.success) {
        throw new Error(json.error?.message || `Request failed (${response.status})`);
      }
      return json.data;
    } catch (err) {
      if (method === 'GET' && attempt < maxAttempts && err instanceof TypeError) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      throw err;
    }
  }

  throw new Error('Request failed after retries');
}

export function fetchPublicRestaurant(
  restaurantSlug: string
): Promise<PublicRestaurantInfo> {
  return apiRequest<PublicRestaurantInfo>(
    `/api/v1/public/r/${encodeURIComponent(restaurantSlug)}`
  );
}

export function fetchPublicMenu(
  restaurantSlug: string,
  branchId?: string
): Promise<PublicMenuResponse> {
  const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  return apiRequest<PublicMenuResponse>(
    `/api/v1/public/r/${encodeURIComponent(restaurantSlug)}/menu${qs}`
  );
}

export function fetchDeliveryQuote(
  restaurantSlug: string,
  payload: {
    orderType: 'DELIVERY' | 'PICKUP';
    branchId?: string;
    latitude?: number;
    longitude?: number;
    subtotalAmount?: number;
  }
): Promise<DeliveryQuoteResult> {
  return apiRequest<DeliveryQuoteResult>(
    `/api/v1/public/r/${encodeURIComponent(restaurantSlug)}/delivery-quote`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function placePublicOrder(
  restaurantSlug: string,
  idempotencyKey: string,
  payload: {
    orderType: 'DELIVERY' | 'PICKUP';
    paymentMethod: 'UPI';
    branchId?: string;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    address?: {
      addressLine1: string;
      addressLine2?: string;
      landmark?: string;
      city: string;
      state: string;
      postalCode: string;
      latitude: number;
      longitude: number;
    };
    notes?: string;
    scheduledFor?: string;
    items: Array<{
      menuItemId: string;
      quantity: number;
    }>;
  }
): Promise<PublicOrderCreated> {
  return apiRequest<PublicOrderCreated>(
    `/api/v1/public/r/${encodeURIComponent(restaurantSlug)}/orders`,
    {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(payload),
    }
  );
}

export function submitUpiClaim(
  restaurantSlug: string,
  trackingToken: string,
  utrReference: string
): Promise<UpiClaimPayload> {
  return apiRequest<UpiClaimPayload>(
    `/api/v1/public/r/${encodeURIComponent(restaurantSlug)}/orders/${encodeURIComponent(trackingToken)}/upi-claim`,
    {
      method: 'POST',
      body: JSON.stringify({ utrReference }),
    }
  );
}

export function fetchOrderTracking(
  restaurantSlug: string,
  trackingToken: string
): Promise<PublicOrderTracking> {
  return apiRequest<PublicOrderTracking>(
    `/api/v1/public/r/${encodeURIComponent(restaurantSlug)}/orders/${encodeURIComponent(trackingToken)}`
  );
}
