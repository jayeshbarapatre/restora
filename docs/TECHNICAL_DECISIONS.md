# Restora — Technical Decisions

1. **PostgreSQL + Prisma with `SET LOCAL` RLS Context (`withTenantScope`)**
   - *Decision:* Combine Express RBAC middleware with transaction-scoped `SET LOCAL` PostgreSQL variables and composite `(restaurant_id, branch_id)` FKs.
   - *Trade-off:* Slightly more boilerplate in route handlers, but eliminates pooled-connection tenant leakage.
2. **Self-Hosted OSRM over Google Maps API / Haversine**
   - *Decision:* Use OpenStreetMap + self-hosted `osrm/osrm-backend` with fail-closed `503` if unreachable.
   - *Trade-off:* Requires ~1–3 GB RAM on the production host for regional `.osm.pbf` graphs, but eliminates all per-request API fees and enforces true road distance.
3. **Manual UPI Verification + App Intent Links**
   - *Decision:* Prefill `upi://pay`, `tez://`, `phonepe://`, `paytmmp://` and QR codes; require staff verification (`VERIFIED`/`REJECTED`) rather than trusting customer UTR claims or screenshots.
   - *Trade-off:* Manual verification step for staff, but prevents fraudulent "fake screenshot" orders without requiring paid payment-gateway subscriptions.
4. **Workbox `NetworkOnly` for Sensitive Customer PWA Routes**
   - *Decision:* Cache static shell and public menu safely, while forcing `NetworkOnly` on `/orders`, `/delivery-quote`, and `/upi-claim`.
   - *Trade-off:* Checkout requires live connectivity, protecting customer PII and payment state from stale/shared device caches.
5. **User-Initiated WhatsApp Links (`https://wa.me/...`)**
   - *Decision:* Open prefilled WhatsApp links rather than automating WhatsApp messages without an official WhatsApp Business API.
   - *Trade-off:* Requires one tap by staff/customer, avoiding paid BSP fees and account-ban risks.
