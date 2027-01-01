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
  ShieldAlert,
} from 'lucide-react';
import { fetchOrderTracking, submitUpiClaim } from '../lib/api';

const ORDER_STEPS: Array<{ status: OrderStatus; label: string; shortLabel: string }> = [
  { status: 'NEW', label: 'Order Received', shortLabel: 'New' },
  { status: 'ACCEPTED', label: 'Accepted', shortLabel: 'Accept' },
  { status: 'PREPARING', label: 'Preparing', shortLabel: 'Prep' },
  { status: 'READY', label: 'Ready', shortLabel: 'Ready' },
  { status: 'DISPATCHED', label: 'Dispatched', shortLabel: 'Sent' },
  { status: 'COMPLETED', label: 'Completed', shortLabel: 'Done' },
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
        <div className="h-28 skeleton" />
        <div className="h-64 skeleton" />
      </div>
    );
  }

  if (trackingQuery.isError || !trackingQuery.data) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-xl font-bold text-base-content">Order Not Found</h1>
        <p className="mt-2 text-sm text-base-content/70">
          {trackingQuery.error instanceof Error
            ? trackingQuery.error.message
            : 'Invalid tracking link.'}
        </p>
        <Link
          to={`/${restaurantSlug}`}
          className="btn btn-primary mt-5"
        >
          Back to Menu
        </Link>
      </div>
    );
  }

  const order = trackingQuery.data;
  // Pickup orders are collected, not dispatched
  const steps =
    order.orderType === 'DELIVERY' || order.status === 'DISPATCHED'
      ? ORDER_STEPS
      : ORDER_STEPS.filter((s) => s.status !== 'DISPATCHED');
  const activeStepIdx = steps.findIndex((s) => s.status === order.status);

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
    <div className="min-h-screen bg-base-200 px-3 py-4 sm:px-4 sm:py-6">
      <div className="mx-auto max-w-xl space-y-3 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to={`/${restaurantSlug}`}
            className="btn btn-ghost btn-sm -ml-2"
          >
            <ArrowLeft className="h-4 w-4" />
            {order.restaurantName} Menu
          </Link>
          <span className="badge badge-neutral font-semibold">
            #{order.orderNumber}
          </span>
        </div>

        {/* Status Card — Compact Horizontal Progress */}
        <section className="card card-border border-base-300 bg-base-100 p-3.5 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-base-content/70">
                Fulfillment Branch
              </p>
              <h1 className="mt-0.5 truncate text-base font-bold text-base-content sm:text-lg">
                {order.branchName} ({order.branchCity})
              </h1>
              <p className="mt-0.5 text-xs text-base-content/70">
                {order.orderType === 'DELIVERY' ? 'Home Delivery' : 'Self Pickup'} ·{' '}
                {order.customerName}
              </p>
              {order.isAdvanceOrder && order.scheduledFor && (
                <p className="mt-1 text-xs font-semibold">
                  Scheduled for: {new Date(order.scheduledFor).toLocaleString()}
                </p>
              )}
            </div>
            <span className="badge badge-primary shrink-0 font-semibold">
              {order.status}
            </span>
          </div>

          {/* Horizontal Progress */}
          <ul className="steps steps-horizontal mt-3 w-full">
            {steps.map((step, idx) => (
              <li
                key={step.status}
                className={`step text-[10px] leading-tight sm:text-xs ${idx <= activeStepIdx ? 'step-primary' : ''}`}
                aria-current={idx === activeStepIdx ? 'step' : undefined}
              >
                <span className="sm:hidden">{step.shortLabel}</span>
                <span className="hidden sm:inline">{step.label}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* UPI Payment Card — Visible Without Scrolling */}
        <section className="card card-border border-base-300 bg-base-100 p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-base-content sm:text-base">
              UPI Payment & Scanner
            </h2>
            <span
              className={`badge gap-1 text-xs font-semibold ${
                order.paymentStatus === 'VERIFIED'
                  ? 'badge-success'
                  : order.paymentStatus === 'CUSTOMER_CLAIMED'
                  ? 'badge-warning'
                  : 'badge-soft'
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
            <p className="alert alert-success mt-3 text-sm">
              Payment verified by {order.branchName}. Thank you!
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {order.upiPayment && (
                <div className="flex flex-row items-center gap-3 rounded-box border border-base-300 bg-base-200 p-3 sm:items-start sm:p-4">
                  <div className="shrink-0 rounded-field bg-white p-2">
                    <QRCodeSVG value={order.upiPayment.intentUri} size={112} />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5 text-left">
                    <p className="truncate text-xs text-base-content/70">
                      Pay to <strong>{order.upiPayment.payeeName}</strong>
                    </p>
                    <p className="truncate text-xs text-base-content">
                      UPI: {order.upiPayment.upiId}
                    </p>
                    <p className="tabular-nums text-xl font-extrabold leading-none text-base-content">
                      ₹{order.upiPayment.amount}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <a
                        href={order.upiPayment.appLinks?.gpay ?? order.upiPayment.intentUri}
                        className="btn btn-soft btn-xs min-h-[34px] sm:btn-sm"
                      >
                        GPay
                      </a>
                      <a
                        href={order.upiPayment.appLinks?.phonepe ?? order.upiPayment.intentUri}
                        className="btn btn-soft btn-xs min-h-[34px] sm:btn-sm"
                      >
                        PhonePe
                      </a>
                      <a
                        href={order.upiPayment.appLinks?.paytm ?? order.upiPayment.intentUri}
                        className="btn btn-soft btn-xs min-h-[34px] sm:btn-sm"
                      >
                        Paytm
                      </a>
                      <a
                        href={order.upiPayment.intentUri}
                        className="btn btn-primary btn-xs min-h-[34px] sm:btn-sm"
                      >
                        Pay UPI
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                </div>
              )}

              <div className="alert alert-warning alert-soft items-start px-3 py-2.5 text-xs">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="text-base-content">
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
                  className="input min-h-[44px] min-w-0 flex-1"
                />
                <button
                  type="submit"
                  disabled={claimSubmitting}
                  className="btn btn-primary min-h-[44px]"
                >
                  {claimSubmitting && <span className="loading loading-spinner loading-xs" />}
                  Submit UTR
                </button>
              </form>

              {claimMessage && (
                <p role="status" className="alert alert-success text-xs">{claimMessage}</p>
              )}
              {claimError && (
                <p role="alert" className="alert alert-error text-xs">{claimError}</p>
              )}
            </div>
          )}
        </section>

        {/* Order Items & Totals */}
        <section className="card card-border border-base-300 bg-base-100 p-5">
          <h2 className="text-base font-bold text-base-content">Order Summary</h2>
          <ul className="mt-3 divide-y divide-base-300">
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

          <div className="mt-3 space-y-1.5 border-t border-base-300 pt-3 text-sm">
            <div className="flex justify-between text-base-content/70">
              <span>Subtotal</span>
              <span className="tabular-nums">₹{order.subtotalAmount}</span>
            </div>
            <div className="flex justify-between text-base-content/70">
              <span>
                Delivery Fee
                {order.deliveryDistanceMeters !== null
                  ? ` (${(order.deliveryDistanceMeters / 1000).toFixed(2)} km)`
                  : ''}
              </span>
              <span className="tabular-nums">₹{order.deliveryFeeAmount}</span>
            </div>
            <div className="flex justify-between pt-1 text-base font-bold text-base-content">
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
              className="btn btn-success min-h-[44px] w-full"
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
