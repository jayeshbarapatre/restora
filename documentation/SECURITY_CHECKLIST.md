# Restora — Production Security Checklist

## Verified Automated & Architectural Controls
- [x] **Multi-Tenant & Branch Isolation:** `restaurantId` and `branchId` scope derived from authenticated RBAC assignments (`AuthMiddleware`) + PostgreSQL `SET LOCAL` RLS transaction context (`withTenantScope`) + composite `(restaurant_id, branch_id)` foreign keys.
- [x] **Financial Privacy Enforcement:** Super Admin, cross-branch view grants, and non-financial staff receive `403` on financial endpoints (`daily_sales`, `expenses`, `payroll`, `purchases`, `financial/reports`, `payment-verify`, `corrections`) without an explicit `FinancialAccessGrant`.
- [x] **Authentication & Session Security:** Argon2id password hashing, short-lived JWT access tokens, `HttpOnly` refresh cookies (`ADMIN_WEB`), refresh token rotation with reuse detection, account lockout after 5 failed attempts, and full session revocation on password reset/change.
- [x] **Payment & Delivery Integrity:** Online checkout enforces **UPI only** (no COD). Customer UTR submission sets `CUSTOMER_CLAIMED` only; manual staff verification is mandatory. Delivery fees are calculated server-side via OSRM road distance (`503` if OSRM unavailable) and snapshotted onto each order.
- [x] **Idempotency & Audit Trail:** `X-Idempotency-Key` prevents duplicate online orders/payments under concurrent retries. `audit_logs` has PostgreSQL `BEFORE UPDATE OR DELETE` immutability triggers; sensitive keys (`password`, `token`, `secret`) are redacted.
- [x] **PWA Caching Security:** Workbox `vite-plugin-pwa` uses `NetworkOnly` for `/orders`, `/delivery-quote`, and `/upi-claim` so customer PII and payment data are never cached in browser service-worker storage.
- [x] **Transport & Network Hardening:** Nginx production config redirects HTTP → HTTPS, enables HSTS/CSP-friendly headers (`nosniff`, `DENY`), sets `Cache-Control: no-store` on `/api/` and `sw.js`, and keeps PostgreSQL + OSRM on `restora_internal` only.

## Pre-Go-Live Operator Actions Required
- [ ] Replace all `.env` secrets (`POSTGRES_PASSWORD`, `JWT_ACCESS_SECRET`) with newly generated production secrets.
- [ ] Provision TLS certificates (`fullchain.pem`, `privkey.pem`) for Nginx HTTPS.
- [ ] Generate regional OSRM `.osm.pbf` map extract via `infrastructure/osrm/prepare-osrm.sh`.
- [ ] Confirm automated `pg_backup` off-site copy (e.g., encrypted object storage / secondary disk) and perform a periodic restore drill.
