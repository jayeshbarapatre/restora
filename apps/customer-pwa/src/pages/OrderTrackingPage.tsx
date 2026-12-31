import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { OrderStatus } from '@restora/shared-types';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import { fetchOrderTracking, submitUpiClaim } from '../lib/api';

const ORDER_STEPS: Array<{ status: OrderStatus; label: string }> = [
  { status: 'NEW', label: 'Order Received' },
  { status: 'ACCEPTED', label: 'Accepted' },
  { status: 'PREPARING', label: 'Preparing' },
  { status: 'READY', label: 'Ready' },
  { status: 'DISPATCHED', label: 'Dispatched' },
  { status: 'COMPLETED', label: 'Completed' },
];

export function OrderTrackingPage() {
  const { restaurantSlug = '', trackingToken = '' } = useParams();
  const [utrInput, setUtrInput] = useState('');
  const [claimSubmitting, setClaimSubmitting] = useState(false);
  const [claimMessage, setClaimMessage] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);

  const trackingQuery = useQuery({
    queryKey: ['public-order-tracking', restaurantSlug, trackingToken],
    queryFn: () => fetchOrderTracking(restaurantSlug, trackingToken),
    refetchInterval: 10000,
  });

  if (trackingQuery.isLoading) {
    return (
      <div className="mx-auto max-w-xl space-y-4 px-4 py-8">
        <div className="h-28 animate-pulse rounded-3xl bg-stone-200" />
        <div className="h-64 animate-pulse rounded-3xl bg-stone-200" />
      </div>
    );
  }

  if (trackingQuery.isError || !trackingQuery.data) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-xl font-bold text-zinc-900">Order Not Found</h1>
        <p className="mt-2 text-sm text-zinc-600">
          {trackingQuery.error instanceof Error
            ? trackingQuery.error.message
            : 'Invalid tracking link.'}
        </p>
        <Link
          to={`/${restaurantSlug}`}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white"
        >
          Back to Menu
        </Link>
      </div>
    );
  }

  const order = trackingQuery.data;
  const activeStepIdx = ORDER_STEPS.findIndex((s) => s.status === order.status);

  const handleUtrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimError(null);
    setClaimMessage(null);
    setClaimSubmitting(true);
    try {
      const res = await submitUpiClaim(
        restaurantSlug,
        trackingToken,
        utrInput.trim()
      );
      setClaimMessage(res.verificationNotice);
      setUtrInput('');
      await trackingQuery.refetch();
    } catch (err) {
      setClaimError(
        err instanceof Error ? err.message : 'Unable to submit UTR reference.'
      );
    } finally {
      setClaimSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 px-4 py-6">
      <div className="mx-auto max-w-xl space-y-5">
        <div className="flex items-center justify-between">
          <Link
            to={`/${restaurantSlug}`}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            {order.restaurantName} Menu
          </Link>
          <span className="rounded-full bg-stone-200 px-3 py-1 text-xs font-bold text-zinc-800">
            #{order.orderNumber}
          </span>
        </div>

        {/* Status Card */}
        <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Fulfillment Branch
              </p>
              <h1 className="mt-0.5 text-lg font-bold text-zinc-900">
                {order.branchName} ({order.branchCity})
              </h1>
              <p className="mt-1 text-xs text-zinc-500">
                {order.orderType === 'DELIVERY' ? 'Home Delivery' : 'Self Pickup'} ·{' '}
                {order.customerName}
              </p>
              {order.isAdvanceOrder && order.scheduledFor && (
                <p className="mt-1 text-xs font-semibold text-brand-700">
                  Scheduled for: {new Date(order.scheduledFor).toLocaleString()}
                </p>
              )}
            </div>
            <span className="rounded-xl bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700">
              {order.status}
            </span>
          </div>

          {/* 6-step Progress */}
          <ol className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {ORDER_STEPS.map((step, idx) => {
              const reached = idx <= activeStepIdx;
              return (
                <li
                  key={step.status}
                  className={`rounded-xl border px-2 py-2 text-center text-[11px] font-semibold ${
                    reached
                      ? 'border-brand-600 bg-brand-50 text-brand-800'
                      : 'border-stone-200 bg-stone-50 text-zinc-400'
                  }`}
                >
                  {step.label}
                </li>
              );
            })}
          </ol>
        </section>

        {/* UPI Payment Card */}
        <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-zinc-900">UPI Payment</h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
                order.paymentStatus === 'VERIFIED'
                  ? 'bg-emerald-100 text-emerald-800'
                  : order.paymentStatus === 'CUSTOMER_CLAIMED'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-stone-100 text-zinc-700'
              }`}
            >
              {order.paymentStatus === 'VERIFIED' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <Clock className="h-3.5 w-3.5" />
              )}
              {order.paymentStatus}
            </span>
          </div>

          {order.paymentStatus === 'VERIFIED' ? (
            <p className="mt-2 text-sm text-emerald-800">
              Payment verified by {order.branchName}. Thank you!
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {order.upiPayment && (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-stone-200 bg-stone-50 p-4 sm:flex-row sm:items-start">
                  <div className="rounded-xl bg-white p-2.5 shadow-xs">
                    <QRCodeSVG value={order.upiPayment.intentUri} size={136} />
                  </div>
                  <div className="flex-1 space-y-2 text-center sm:text-left">
                    <p className="text-xs text-zinc-500">
                      Payable to <strong>{order.upiPayment.payeeName}</strong>
                    </p>
                    <p className="font-mono text-xs text-zinc-700">
                      UPI ID: {order.upiPayment.upiId}
                    </p>
                    <p className="tabular-nums text-xl font-extrabold text-zinc-900">
                      ₹{order.upiPayment.amount}
                    </p>
                    <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                      <a
                        href={order.upiPayment.appLinks?.gpay ?? order.upiPayment.intentUri}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-zinc-900 px-3 text-xs font-bold text-white hover:bg-zinc-800"
                      >
                        Google Pay
                      </a>
                      <a
                        href={order.upiPayment.appLinks?.phonepe ?? order.upiPayment.intentUri}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-purple-700 px-3 text-xs font-bold text-white hover:bg-purple-800"
                      >
                        PhonePe
                      </a>
                      <a
                        href={order.upiPayment.appLinks?.paytm ?? order.upiPayment.intentUri}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-sky-600 px-3 text-xs font-bold text-white hover:bg-sky-700"
                      >
                        Paytm
                      </a>
                      <a
                        href={order.upiPayment.intentUri}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 text-xs font-bold text-white hover:bg-brand-700"
                      >
                        Pay via UPI App
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  {order.paymentStatus === 'CUSTOMER_CLAIMED'
                    ? `UTR (${order.latestUtrClaim}) submitted — awaiting manual verification by branch staff.`
                    : 'After paying via UPI, submit your 12-digit UTR / transaction reference below so branch staff can verify your payment.'}
                </span>
              </div>

              <form onSubmit={handleUtrSubmit} className="flex gap-2">
                <input
                  type="text"
                  required
                  minLength={6}
                  maxLength={40}
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value)}
                  placeholder="Enter UPI UTR / Reference ID"
                  className="flex-1 rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={claimSubmitting}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-zinc-900 px-4 text-xs font-bold text-white hover:bg-zinc-800 disabled:opacity-60"
                >
                  {claimSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Submit UTR
                </button>
              </form>

              {claimMessage && (
                <p className="text-xs font-medium text-emerald-700">{claimMessage}</p>
              )}
              {claimError && (
                <p className="text-xs font-medium text-rose-700">{claimError}</p>
              )}
            </div>
          )}
        </section>

        {/* Order Items & Totals */}
        <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-bold text-zinc-900">Order Summary</h2>
          <ul className="mt-3 divide-y divide-stone-100">
            {order.items.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between py-2.5 text-sm"
              >
                <span>
                  <strong className="tabular-nums">{item.quantity}×</strong>{' '}
                  {item.itemNameSnapshot}
                </span>
                <span className="tabular-nums font-medium">₹{item.lineTotal}</span>
              </li>
            ))}
          </ul>

          <div className="mt-3 space-y-1.5 border-t border-stone-200 pt-3 text-sm">
            <div className="flex justify-between text-zinc-600">
              <span>Subtotal</span>
              <span className="tabular-nums">₹{order.subtotalAmount}</span>
            </div>
            <div className="flex justify-between text-zinc-600">
              <span>
                Delivery Fee
                {order.deliveryDistanceMeters !== null
                  ? ` (${(order.deliveryDistanceMeters / 1000).toFixed(2)} km)`
                  : ''}
              </span>
              <span className="tabular-nums">₹{order.deliveryFeeAmount}</span>
            </div>
            <div className="flex justify-between pt-1 text-base font-bold text-zinc-900">
              <span>Grand Total</span>
              <span className="tabular-nums">₹{order.totalAmount}</span>
            </div>
          </div>

          <div className="mt-4">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                `Order #${order.orderNumber} at ${order.restaurantName} (${order.branchName}) — Status: ${order.status}, Total: ₹${order.totalAmount}. Track: ${window.location.href}`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-emerald-50 px-4 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
            >
              Share Order via WhatsApp
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
