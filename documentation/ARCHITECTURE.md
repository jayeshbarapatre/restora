# System Architecture — Restora

**Document Status:** Phase 0 Blueprint (Awaiting Approval)  
**Workspace Inspected:** `h:\Rest_Ora` (Confirmed empty workspace, zero existing files or Git history; safe to initialize cleanly in Phase 1).

---

## 1. Local Environment & Hardware Baseline (Inspected)

Verification performed on the development workstation prior to blueprint design:
- **OS / Architecture:** Windows (`windows_x64`), 16 logical processors, ~32 GiB RAM (`34,071,449,600` bytes).
- **Toolchain Installed:**
  - Git `2.52.0.windows.1`
  - Node.js `v24.16.0`, npm `11.13.0`, pnpm `10.33.0`
  - Docker `29.6.2` + Docker Compose `v5.3.1` *(Note: Docker Desktop Linux engine must be running before starting containers)*
  - Flutter `3.50.2` (stable) + Dart `3.14.2`
  - OpenJDK `21.0.12` + Android SDK directory detected at `%LOCALAPPDATA%\Android\Sdk` *(note: `ANDROID_HOME` env var is currently unset)*
  - PostgreSQL CLI `psql 18.1`, Python `3.14.6`

---

## 2. High-Level Platform Architecture

Restora follows a **modular monolith backend + multi-client monorepo** architecture. A modular monolith (strict domain modules inside one Express/TypeScript API service backed by PostgreSQL) avoids premature microservice overhead while enforcing strong module boundaries, ACID database transactions across orders/inventory/payments, and clean deployment via Docker Compose.

```mermaid
flowchart TD
    subgraph Clients["Client Applications (Zero Secrets in Frontend)"]
        ADMIN["Restora Admin Panel\n(React + Vite + TS + Tailwind)"]
        MOBILE["Restora Mobile App\n(Flutter + Drift SQLite + fl_chart)"]
        PWA["Restora Customer PWA\n(React + Vite + TS + Tailwind)"]
    end

    subgraph Edge["Edge & Ingress"]
        NGINX["Nginx Reverse Proxy\nTLS Termination / Rate Limit / Static PWA & Admin"]
    end

    subgraph Core["Backend Services (Docker Compose)"]
        API["Restora REST API\n(Node.js + Express + TS + Prisma)"]
        WORKER["Background Scheduler / Worker\n(Advance Order Reminders, Backups, Outbox)"]
        PG[("PostgreSQL 17/18\nMulti-Tenant DB + Audit + RLS")]
        OSRM["Self-Hosted OSRM Engine\n(OpenStreetMap Road Routing)"]
        FILES["Local / Volume Object Storage\n(Menu Photos, Encrypted Backups)"]
    end

    ADMIN -->|HTTPS JSON REST| NGINX
    MOBILE -->|HTTPS JSON REST| NGINX
    PWA -->|HTTPS JSON REST| NGINX
    NGINX -->|/api/v1/*| API
    NGINX -->|Static Build| ADMIN
    NGINX -->|Static Build| PWA

    API -->|Prisma + Scoped Transactions| PG
    API -->|Road Distance Query| OSRM
    API -->|Media & Backup Refs| FILES
    WORKER -->|Scheduled Jobs| PG
    WORKER -->|pg_dump + Checksum| FILES
```

### Architectural Invariants
1. **Single Authoritative API:** All three frontends interact exclusively with `apps/api` over versioned REST (`/api/v1/...`). No frontend directly accesses PostgreSQL, OSRM internal ports, or backup volumes.
2. **Backend-Enforced Multi-Tenancy & Branch Isolation:** Client payloads never decide tenant/branch authorization; the API derives authorized `restaurantId` and `branchId` permissions from the authenticated user's active assignments and grants.
3. **No Consolidated Financials:** Financial modules always require a single explicit `branchId` path/query parameter and reject multi-branch or restaurant-wide financial aggregation at middleware, service, and query levels.

---

## 3. Complete Monorepo Folder Structure

```text
Rest_Ora/
├── apps/
│   ├── api/                                # Backend REST API & background worker
│   │   ├── prisma/
│   │   │   ├── schema.prisma               # Authoritative PostgreSQL schema
│   │   │   ├── migrations/                 # Versioned SQL migrations
│   │   │   └── seeds/                      # System permissions, roles & optional UAT data
│   │   ├── src/
│   │   │   ├── config/                     # Env validation (Zod), logger, constants
│   │   │   ├── middleware/                 # Auth, RBAC, tenant/branch guard, rate limit, error handler
│   │   │   ├── common/                     # Pagination, idempotency, decimal money, audit helper
│   │   │   ├── modules/                    # Domain-isolated modules (routes -> controller -> service -> repo)
│   │   │   │   ├── auth/
│   │   │   │   ├── platform/               # Super Admin restaurant setup & platform health
│   │   │   │   ├── restaurants/
│   │   │   │   ├── branches/
│   │   │   │   ├── rbac/                   # Roles, permissions, cross-branch & financial grants
│   │   │   │   ├── customers/
│   │   │   │   ├── menu/
│   │   │   │   ├── orders/
│   │   │   │   ├── advance-orders/
│   │   │   │   ├── kitchen/
│   │   │   │   ├── delivery/               # OSRM client, distance calc, fee rule snapshotting
│   │   │   │   ├── payments/               # UPI intent/QR generation & manual verification
│   │   │   │   ├── daily-sales/
│   │   │   │   ├── expenses/
│   │   │   │   ├── staff/
│   │   │   │   ├── attendance/
│   │   │   │   ├── payroll/
│   │   │   │   ├── inventory/
│   │   │   │   ├── recipes/
│   │   │   │   ├── purchases/
│   │   │   │   ├── suppliers/
│   │   │   │   ├── pnl-reports/            # Strictly single-branch P&L and exports
│   │   │   │   ├── notifications/
│   │   │   │   ├── audit-logs/
│   │   │   │   └── backups/
│   │   │   ├── worker/                     # Advance order reminders & backup scheduler
│   │   │   ├── app.ts
│   │   │   └── server.ts
│   │   ├── tests/                          # Unit, integration, RBAC isolation & contract tests
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── admin-web/                          # Restora Admin Panel (React + Vite + TS + Tailwind)
│   │   ├── public/
│   │   ├── src/
│   │   │   ├── app/                        # Router, providers, auth context, error boundary
│   │   │   ├── design-system/              # Design tokens (CSS vars), UI primitives (Button, Card, Table, Drawer)
│   │   │   ├── features/                   # Feature modules mirroring backend modules
│   │   │   ├── hooks/                      # Permission hooks, branch context hook, query hooks
│   │   │   ├── layouts/                    # Responsive shell (sidebar desktop / compact drawer + bottom bar mobile)
│   │   │   └── main.tsx
│   │   ├── index.html
│   │   ├── package.json
│   │   └── vite.config.ts
│   │
│   ├── customer-pwa/                       # Restora Customer PWA (React + Vite + TS + Tailwind)
│   │   ├── public/                         # PWA manifest, service worker assets, icons
│   │   ├── src/
│   │   │   ├── app/                        # /:restaurantSlug routing, error & offline fallback
│   │   │   ├── design-system/              # Mobile-first tokens & compact touch components
│   │   │   ├── features/
│   │   │   │   ├── menu/                   # Category tabs, item cards, modifiers
│   │   │   │   ├── cart/                   # Persistent cart (localStorage keyed by restaurantSlug)
│   │   │   │   ├── location/               # Address form, OSM map picker, nearest branch + fee quote
│   │   │   │   ├── checkout/               # Order placement, advance slot, UPI QR/intent pay
│   │   │   │   └── tracking/               # Live order status tracker + receipt
│   │   │   └── main.tsx
│   │   ├── index.html
│   │   ├── package.json
│   │   └── vite.config.ts
│   │
│   └── mobile/                             # Restora Mobile App (Flutter + Dart)
│       ├── lib/
│       │   ├── core/                       # Config, HTTP client, auth interceptor, secure storage, theme
│       │   ├── data/
│       │   │   ├── local/drift/            # SQLite/Drift database, DAOs, SyncOutbox table
│       │   │   └── remote/                 # REST API DTOs & endpoints
│       │   ├── domain/                     # Entities, permission evaluator, sync conflict logic
│       │   ├── features/                   # Feature-first modules (dashboard w/ fl_chart, orders, kitchen, etc.)
│       │   └── main.dart
│       ├── test/                           # Unit, Drift DB, widget & permission parity tests
│       └── pubspec.yaml
│
├── packages/
│   ├── shared-types/                       # Shared TS interfaces, API envelopes, Role/Permission enums, error codes
│   ├── shared-validation/                  # Shared Zod schemas, delivery fee math helpers, order transition rules
│   └── api-client/                         # Typed fetch/ky wrapper for admin-web & customer-pwa
│
├── infrastructure/
│   ├── compose/
│   │   ├── docker-compose.base.yml         # Postgres, API, Worker, OSRM, Nginx shared definitions
│   │   ├── docker-compose.dev.yml          # Local dev overrides (exposed ports, hot-reload friendly)
│   │   └── docker-compose.prod.yml         # Hardened prod config (internal DB network, TLS, resource limits)
│   ├── docker/
│   │   ├── api.Dockerfile
│   │   ├── web.Dockerfile
│   │   └── backup.Dockerfile
│   ├── nginx/
│   │   ├── nginx.dev.conf
│   │   └── nginx.prod.conf
│   ├── osrm/
│   │   ├── prepare-osrm.sh                 # Download OSM PBF & run osrm-extract / partition / customize
│   │   └── README.md
│   └── postgres/
│       ├── init.sql
│       ├── backup.sh
│       └── restore.sh
│
├── documentation/                          # Phase 0 Blueprint & living technical docs
├── tests/                                  # Cross-surface integration / Playwright E2E tests
├── .editorconfig
├── .env.example
├── .gitignore
├── package.json                            # pnpm root scripts
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

---

## 4. Multi-Tenant & Branch Data Isolation Strategy

Restora uses a **Shared Database, Shared Schema with Mandatory Tenant & Branch Discriminators + PostgreSQL Row-Level Security (RLS) Defense-in-Depth**:

1. **Why Shared Schema + Discriminators (over DB-per-tenant or Schema-per-tenant):**
   - Supports unlimited restaurants and unlimited branches without connection-pool exhaustion or N-database migration drift.
   - Enables simple single-backup / point-in-time recovery while keeping queries fast via composite indexes starting with `(restaurant_id, branch_id, ...)`.
2. **Application Isolation Layer:**
   - Every tenant-scoped table carries `restaurant_id UUID NOT NULL`.
   - Every branch-scoped operational or financial table carries BOTH `restaurant_id UUID NOT NULL` AND `branch_id UUID NOT NULL`, plus composite foreign keys (`(restaurant_id, branch_id) -> Branch(restaurant_id, id)`) where appropriate so a row in Branch A can never reference an item/order in Branch B.
   - A centralized `ScopeContext` middleware resolves the caller's effective rights (`restaurantId`, allowed `branchIds`, `viewOnlyBranchIds`, `financialBranchIds`) per request—never trusting client-supplied IDs without membership/grant verification.
3. **PostgreSQL RLS Defense-in-Depth Layer:**
   - API transactions wrap sensitive operations using Prisma `$transaction` + `SET LOCAL app.user_id = ...; SET LOCAL app.restaurant_id = ...; SET LOCAL app.branch_id = ...;`.
   - RLS policies provide a second line of defense against developer query bugs. *(Implementation detail: database migrations & background system tasks use a dedicated privileged migration role, whereas runtime API connections use a non-superuser role subject to RLS.)*
4. **Cross-Branch & Super Admin Financial Firewall:**
   - **Rule:** Cross-branch view grants allow only `GET` endpoints marked `isFinancial = false` (e.g., menu status, live order status count if authorized—never P&L, daily sales totals, cash drawers, expenses, payroll, purchases, or bank/UPI settlement totals).
   - **Rule:** Super Admin accounts (`isSuperAdmin = true`) bypass only platform restaurant-creation/configuration boundaries; financial middleware explicitly checks `FinancialAccessGrant` even when `isSuperAdmin === true`.

---

## 5. Client Application Architectures

### 5.1 Restora Admin Panel (`apps/admin-web`)
- **Pattern:** Feature-sliced modular React SPA with strict separation between UI components, API client hooks, and permission guards.
- **State & Data:**
  - Server state managed via **TanStack Query** (cache keyed by `[restaurantId, branchId, resource, params]`; switching branches invalidates/isolates active view caches cleanly so Branch A data never flashes on Branch B).
  - Auth state held in React memory (never `localStorage`) backed by `HttpOnly` refresh cookie bootstrap (`/auth/refresh`).
- **Design System & Responsiveness:**
  - Centralized CSS custom properties (tokens for surface, ink, primary brand accent, semantic statuses, spacing on 8px/4px scale, tabular numerals for INR amounts & dates).
  - Desktop (`>=1024px`): Collapsible left navigation rail + single-branch context switcher in header + dense tabular views.
  - Mobile browser (`320px–767px`): Compact sticky top bar with branch badge + slide-over navigation drawer + card-list transformation of tables so horizontal scrolling is eliminated and key actions stay within thumb reach (min 44×44px targets).
- **UI Permission Parity:** Driven solely by `/auth/me` capability manifest returned by the server (matching Flutter Mobile App's capabilities 1:1) to hide/disable unavailable actions while the backend strictly enforces every endpoint.

### 5.2 Restora Mobile App (`apps/mobile`)
- **Pattern:** Clean Architecture / Feature-First structure (`core`, `data`, `domain`, `features`) using **Riverpod** (or **Bloc**) for deterministic state management, **go_router** for role-guarded routing, **Dio** with interceptors for REST + token refresh, **Drift (SQLite)** for local relational storage & sync outbox, and **fl_chart** for compact branch KPI visualizations.
- **Security:** Tokens stored strictly in `flutter_secure_storage` (Android Keystore / iOS Keychain). Certificate pinning template prepared for production HTTPS.
- **UX Focus:** Compact role-adaptive home screen (Owner vs Kitchen vs Rider vs Cashier see task-focused tabs with minimal vertical scrolling), instant branch switcher (only for branches the user is authorized to access), and identical RBAC capability map synced from backend.

### 5.3 Restora Customer PWA (`apps/customer-pwa`)
- **Pattern:** Lightweight, high-speed React + Vite + Tailwind app compiled with `vite-plugin-pwa` (Workbox asset caching for static shell & menu assets).
- **Entry & Routing:**
  - Accessed via `https://<domain>/r/:restaurantSlug` (or custom QR code pointing directly to `/r/:restaurantSlug` or `/r/:restaurantSlug?branch=:branchSlug` for optional branch preselection if desired).
  - No forced sign-up or app installation required.
- **Core Flow:**
  1. Load restaurant branding & active menu categories/items (mobile-first category pills, compact item cards, sticky mini-cart bar).
  2. Cart drawer with item modifiers & quantity steppers.
  3. Address entry with **OpenStreetMap** interactive pin (`Leaflet` + OSM tiles / Nominatim search fallback or manual coordinates) → backend queries self-hosted **OSRM** across all active branches of that restaurant → automatically selects **nearest active branch within 50 km** and returns road distance + calculated delivery fee (`max(₹40, ...)`).
  4. Choose `IMMEDIATE` or `ADVANCE` schedule slot.
  5. Checkout sends order with `idempotencyKey` → API creates order (`NEW`) + returns branch UPI intent link (`upi://pay?...`) & branch QR code prefilled with exact `totalAmount`.
  6. Customer completes payment in their UPI app, optionally submits their 12-digit UTR reference (status moves to `CUSTOMER_CLAIMED`, **not** `VERIFIED`), and tracks real-time/polled order progress (`NEW → ACCEPTED → PREPARING → READY → DISPATCHED → COMPLETED`) via unguessable `trackingToken`.

---

## 6. Offline Synchronization Strategy (Mobile App & Resilient Web)

1. **Scope of Offline Support:**
   - **Supported Offline Reads (Drift SQLite cache):** Active branch menu, branch staff roster, active orders snapshot, inventory items list.
   - **Supported Offline Queued Writes (Safe Branch Operations):** Walk-in cash order creation (with local provisional reference number until server assigns official sequential order number), kitchen status step updates (`ACCEPTED`/`PREPARING`/`READY`), attendance check-ins, and draft expense entries.
   - **Online-Required Actions (Must Fail Safe Offline):** Delivery fee road-distance quoting (requires OSRM), UPI payment verification (requires server authority), payroll finalization, order corrections/refunds, user/grant changes, and backups.
2. **Outbox Pattern (`SyncOutbox` in Drift SQLite):**
   - Every offline write generates a UUID v4 `clientSyncId` / `idempotencyKey` and records `baseVersion` (optimistic concurrency timestamp/version) in `SyncOutbox`.
   - When connectivity returns (`connectivity_plus` + periodic retry with exponential backoff), the mobile sync worker pushes queued mutations sequentially in FIFO order to idempotent REST endpoints.
3. **Conflict Resolution & Safety Rules:**
   - **Idempotency:** Server stores `IdempotencyRecord` keyed by `(userId, branchId, endpoint, idempotencyKey)`; network retries return the original success response without duplicating orders, ledger deductions, or expenses.
   - **Order Status Conflicts:** Monotonic state-machine validation on server prevents backward regression (e.g., if Kitchen Web already moved an order to `READY`, a stale mobile `PREPARING` replay receives `409 CONFLICT` and refreshes local Drift cache from server truth).
   - **Inventory Conflicts:** Inventory uses append-only `InventoryLedger` deltas rather than overwriting absolute stock counts, preventing lost updates across concurrent devices.
   - **Re-authentication Safety:** If a user's role or branch grant was revoked while offline, queued mutations fail with `403 FORBIDDEN`, are quarantined in the local app's "Sync Attention Required" queue (never silently dropped or bypassed), and require owner/admin review.

---

## 7. Error Handling, Logging & Observability

1. **Structured Logging (`Pino`):**
   - JSON logs in backend API and worker containing `timestamp`, `level`, `correlationId` (`X-Request-Id`), `userId`, `restaurantId`, `branchId`, `route`, `statusCode`, `durationMs`, and error `code`.
   - **PII/Secret Redaction:** Redact `password`, `token`, `authorization`, `cookie`, `upiVpa` (partially masked in logs if needed), and raw SQL parameter values in production logs.
2. **Standardized Error Handling:**
   - Typed `AppError` hierarchy (`ValidationError`, `AuthenticationError`, `AuthorizationError`, `NotFoundError`, `ConflictError`, `DomainRuleError`, `ExternalDependencyError`).
   - Global Express error middleware maps Prisma errors (`P2002`, `P2003`, `P2025`), Zod validation errors, and unexpected exceptions to a single envelope (`{ success: false, error: { code, message, details, requestId } }`) without ever leaking stack traces in production.
3. **Immutable Audit Trail (`AuditLog`):**
   - Separate from ephemeral application logs: persisted inside the **same database transaction** as the business mutation for login anomalies, branch/restaurant changes, role/grant changes, menu price edits, order status overrides, order corrections/refunds, UPI payment verification/rejection, expense approvals, payroll finalization, inventory adjustments, and backup/restore triggers.

---

## 8. Backup & Restore Strategy

1. **Automated Backups:**
   - Scheduled `backup-worker` runs daily logical backups (`pg_dump --format=custom --blobs`) + uploads/media tarball (`tar.gz`), computes SHA-256 checksums, encrypts archives at rest using open-source **age** or **OpenSSL AES-256-GCM** (key stored outside DB/repo), and records metadata in `BackupJob`.
   - Local retention policy (e.g., 7 daily, 4 weekly, 3 monthly) + optional encrypted off-site replication target (configurable S3-compatible / SSH / Rclone open-source sync once production hosting is finalized).
2. **Restore Strategy & Verification:**
   - **Golden Rule:** An untested backup is not a backup. Weekly/monthly restore drill into an isolated staging PostgreSQL instance verifies schema integrity and checksum parity.
   - Controlled restore script (`infrastructure/postgres/restore.sh`) enables maintenance mode, restores into a fresh verification DB first, validates row counts and audit hash/sanity checks, and swaps cleanly.
   - **Tenant/Branch Data Export:** Read-only JSON/CSV exports per branch (strictly gated by owner/financial grants) are supported without weakening platform-wide DR snapshots.

---

## 9. Deployment & Resource Realism

- **Local Development (`docker-compose.dev.yml`):** PostgreSQL + API + Worker + OSRM (regional extract) + Nginx + Vite/Flutter local toolchains run smoothly within the host's 32 GiB RAM.
- **Production Caution (No Free Unlimited Hosting Assumptions):**
  - Free-tier PaaS/containers typically cap RAM at 512 MB–1 GB and sleep on inactivity. **Self-hosted OSRM** for a full-country road network (e.g. India `.osm.pbf`) can require several GB of RAM using MLD/CH, whereas a **state/regional extract** (e.g. Maharashtra or relevant operating state) typically fits inside ~500 MB–1.5 GB RAM.
  - Therefore, production deployment (deferred until hardware/network decisions are finalized per Master Prompt §11) should provision dedicated VPS/VM capacity sized to the selected OSRM geographic extract, PostgreSQL working set, and encrypted off-site backup storage—avoiding assumptions of unlimited free hosting.

---

## 10. Major Unresolved Architectural Decisions

1. **OSRM Geographic Coverage:** Full-India OSM extract vs regional/state extract (major RAM impact).
2. **Real-time Update Transport:** Server-Sent Events (SSE) / WebSockets (`Socket.IO` or `ws`) vs adaptive HTTP polling for Kitchen Display and Customer Order Tracking (SSE is lightweight over Nginx and works cleanly with REST).
3. **Media Storage Target:** Local Docker volume served via Nginx `/media/*` initially vs self-hosted MinIO (S3-compatible open source) when scaling multi-node.
4. **Customer PWA Map Rendering:** Public OSM raster tiles (subject to OSM Tile Usage Policy—not suitable for heavy commercial load without caching/attribution) vs self-hosted/open vector tile proxy or coordinate entry + address autocomplete via self-hosted Photon/Nominatim.
