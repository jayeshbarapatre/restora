# Restora — API Specification

**Base URL:** `/api/v1`  
**Response Envelope:** `{ "success": true, "data": ..., "meta": { "requestId", ... } }` or `{ "success": false, "error": { "code", "message", "details" } }`.

## 1. Authentication & RBAC
- `POST /auth/login` — Email/phone + password + `clientPlatform` (`ADMIN_WEB`, `MOBILE_APP`); sets `HttpOnly` refresh cookie on `ADMIN_WEB`.
- `POST /auth/refresh` — Rotates refresh session; detects token reuse and revokes token family.
- `POST /auth/logout` — Revokes active session.
- `POST /auth/password-reset/request` & `POST /auth/password-reset/confirm`
- `GET /auth/me`, `PATCH /auth/me`, `POST /auth/change-password`, `GET /auth/sessions`
- `GET /rbac/capabilities` & `GET /rbac/roles` — Identical capability manifest for web and mobile.

## 2. Platform & Tenant Governance
- `GET /platform/dashboard` — Non-financial platform KPIs & audit activity (Super Admin).
- `GET / POST / PATCH /platform/restaurants`
- `GET / POST /platform/backups` & `POST /platform/backups/:backupId/verify`
- `GET / PATCH /restaurants/:restaurantId`
- `GET / POST / PATCH /restaurants/:restaurantId/branches` & `PATCH .../status`, `PATCH .../settings`, `GET / PUT .../delivery-config`, `PUT .../menu-items/:menuItemId`
- `GET / POST /restaurants/:restaurantId/branches/:branchId/users`, `.../cross-branch-grants`, `.../financial-grants`

## 3. Operations, Accounting & Reports *(Strict Single-Branch)*
- `GET /restaurants/:restaurantId/branches/:branchId/dashboard`
- `GET / POST /.../daily-sales`, `GET / POST /.../daily-sales-closes`
- `GET / POST /.../expenses`
- `GET / POST / PATCH /.../staff`, `POST /.../staff/:staffId/transfer`, `GET / PUT /.../attendance`
- `GET / POST /.../payroll-runs`, `POST /.../payroll-runs/:runId/finalize`, `POST /.../payroll-entries/:entryId/payments`
- `GET / POST /.../inventory`, `POST /.../inventory/:itemId/movements`
- `GET / POST /.../suppliers`, `GET / POST /.../purchases`, `POST /.../purchases/:poId/payments`
- `GET / POST / PUT /.../menu-items`, `GET / PUT /.../recipes/:menuItemId`
- `GET /restaurants/:restaurantId/branches/:branchId/reports/financial` *(Financial-gated, single branch only)*

## 4. Orders, Kitchen, UPI & Dispatch
- `GET /restaurants/:restaurantId/branches/:branchId/orders` & `GET .../orders/:orderId`
- `GET /restaurants/:restaurantId/branches/:branchId/kitchen/orders`
- `PATCH /restaurants/:restaurantId/branches/:branchId/orders/:orderId/status`
- `POST /restaurants/:restaurantId/branches/:branchId/orders/:orderId/payment-verify`
- `POST /restaurants/:restaurantId/branches/:branchId/orders/:orderId/dispatch`
- `POST /restaurants/:restaurantId/branches/:branchId/orders/:orderId/corrections`
- `GET / POST .../advance-orders/reminders` & `.../process-reminders`

## 5. Public Customer Ordering PWA (`/api/v1/public`)
- `GET /r/:restaurantSlug` & `GET /r/:restaurantSlug/menu`
- `POST /r/:restaurantSlug/delivery-quote`
- `POST /r/:restaurantSlug/orders` *(UPI only, `X-Idempotency-Key`)*
- `POST /r/:restaurantSlug/orders/:trackingToken/upi-claim`
- `GET /r/:restaurantSlug/orders/:trackingToken`
