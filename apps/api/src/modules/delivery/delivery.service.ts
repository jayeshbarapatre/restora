import type { DeliveryRoundingMode } from '@restora/shared-types';
import { AppError } from '../../common/errors.js';

export interface RoadRoutingProvider {
  getRoadDistanceMeters(
    originLat: number,
    originLon: number,
    destLat: number,
    destLon: number
  ): Promise<number>;
}

export class HttpOsrmRoutingProvider implements RoadRoutingProvider {
  constructor(private readonly baseUrl: string) {}

  async getRoadDistanceMeters(
    originLat: number,
    originLon: number,
    destLat: number,
    destLon: number
  ): Promise<number> {
    const trimmedBase = this.baseUrl.replace(/\/+$/, '');
    const url = `${trimmedBase}/route/v1/driving/${originLon},${originLat};${destLon},${destLat}?overview=false`;

    let response: Response;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        response = await fetch(url, { signal: controller.signal });
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      throw new AppError(
        503,
        'ROUTING_SERVICE_UNAVAILABLE',
        'Road routing service (OSRM) is unavailable. Please try again shortly.'
      );
    }

    if (!response.ok) {
      throw new AppError(
        503,
        'ROUTING_SERVICE_UNAVAILABLE',
        `Road routing service returned status ${response.status}`
      );
    }

    const payload = (await response.json()) as {
      code?: string;
      routes?: Array<{ distance?: number }>;
    };

    const distance = payload.routes?.[0]?.distance;
    if (
      payload.code !== 'Ok' ||
      typeof distance !== 'number' ||
      !Number.isFinite(distance)
    ) {
      throw new AppError(
        503,
        'ROUTING_SERVICE_UNAVAILABLE',
        'Road routing service returned an invalid route response'
      );
    }

    return Math.max(0, Math.round(distance));
  }
}

export interface DeliveryFeeRule {
  perKmRate: number;
  minimumFee: number;
  maxRadiusKm: number;
  roundingMode: DeliveryRoundingMode;
}

export interface DeliveryFeeEvaluation {
  eligible: boolean;
  distanceMeters: number;
  distanceKm: number;
  billableKm: number;
  deliveryFeeAmount: number;
  rejectionReason: string | null;
}

export function calculateDeliveryFee(
  distanceMeters: number,
  rule: DeliveryFeeRule
): DeliveryFeeEvaluation {
  const safeMeters = Math.max(0, distanceMeters);
  const distanceKm = Number((safeMeters / 1000).toFixed(3));

  if (distanceKm > rule.maxRadiusKm) {
    return {
      eligible: false,
      distanceMeters: safeMeters,
      distanceKm,
      billableKm: 0,
      deliveryFeeAmount: 0,
      rejectionReason: `Address is ${distanceKm.toFixed(1)} km away, exceeding the ${rule.maxRadiusKm} km delivery radius.`,
    };
  }

  const billableKm =
    rule.roundingMode === 'ROUND_UP_KM'
      ? Math.ceil(distanceKm)
      : Number(distanceKm.toFixed(2));

  let fee = Math.max(rule.minimumFee, billableKm * rule.perKmRate);
  if (rule.roundingMode === 'ROUND_UP_RUPEE') {
    fee = Math.ceil(fee);
  }

  return {
    eligible: true,
    distanceMeters: safeMeters,
    distanceKm,
    billableKm,
    deliveryFeeAmount: Number(fee.toFixed(2)),
    rejectionReason: null,
  };
}

export function buildUpiIntentUri(params: {
  upiId: string;
  payeeName: string;
  amount: string;
  currency: string;
  transactionNote: string;
  orderNumber: string;
}): string {
  const query = new URLSearchParams({
    pa: params.upiId,
    pn: params.payeeName,
    am: params.amount,
    cu: params.currency,
    tn: params.transactionNote,
    tr: params.orderNumber,
  });
  return `upi://pay?${query.toString()}`;
}

export function buildUpiAppLinks(params: {
  upiId: string;
  payeeName: string;
  amount: string;
  currency: string;
  transactionNote: string;
  orderNumber: string;
}) {
  const query = new URLSearchParams({
    pa: params.upiId,
    pn: params.payeeName,
    am: params.amount,
    cu: params.currency,
    tn: params.transactionNote,
    tr: params.orderNumber,
  }).toString();

  return {
    generic: `upi://pay?${query}`,
    gpay: `tez://upi/pay?${query}`,
    phonepe: `phonepe://pay?${query}`,
    paytm: `paytmmp://pay?${query}`,
  };
}
