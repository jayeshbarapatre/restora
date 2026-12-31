# Restora — Payment & Delivery Architecture

## 1. Order & Payment Lifecycle

```mermaid
stateDiagram-v2
  [*] --> NEW: Customer Places UPI Order
  NEW --> ACCEPTED: Staff Accepts
  ACCEPTED --> PREPARING: Kitchen Starts
  PREPARING --> READY: Kitchen Completes
  READY --> DISPATCHED: Staff Books Porter/Rapido/Uber
  DISPATCHED --> COMPLETED: Delivered / Picked Up
```

```mermaid
stateDiagram-v2
  [*] --> PENDING: UPI Intent / QR Generated
  PENDING --> CUSTOMER_CLAIMED: Customer Submits UTR
  CUSTOMER_CLAIMED --> VERIFIED: Staff Confirms Bank Credit
  CUSTOMER_CLAIMED --> FAILED: Staff Rejects Claim
  PENDING --> VERIFIED: Staff Confirms Directly
```

- **Online Orders:** **UPI only** (no COD). Generates branch-specific `upi://pay` QR + Google Pay (`tez://`), PhonePe (`phonepe://`), Paytm (`paytmmp://`), and generic UPI links with prefilled amount.
- **Manual Verification Mandatory:** Customer UTR submission or screenshot upload **never** marks an order `VERIFIED`. Staff must manually verify incoming bank credit.
- **Duplicate Prevention:** `X-Idempotency-Key` enforced by `UNIQUE(restaurant_id, idempotency_key)` on `orders`.
- **Corrections & Refunds:** Customers cannot cancel; staff cannot casually delete orders. Exceptional refunds/adjustments are recorded in `order_corrections` with full audit trail.

## 2. Road-Distance Delivery Pricing (OSRM)
- **Routing Engine:** Self-hosted OSRM (`osrm/osrm-backend`) using free OpenStreetMap data (`OSRM_BASE_URL/route/v1/driving/...`). Google Maps API is prohibited.
- **Fail-Closed Policy:** If OSRM is unreachable, API returns `503 ROUTING_SERVICE_UNAVAILABLE` — never falls back to straight-line Haversine distance.
- **Initial Prabhu Egg Center Rule:** `max(₹40, ceil(road_distance_km) × ₹12)`, max radius `50 km`.
- **Snapshot Immutability:** `delivery_distance_meters`, `delivery_fee_amount`, and `delivery_rule_snapshot` are saved on `orders` at checkout.
- **Third-Party Dispatch:** Staff manually book Porter, Rapido, Uber, or self-rider and record `deliveryPartner`, `bookingReference`, and rider contact.
