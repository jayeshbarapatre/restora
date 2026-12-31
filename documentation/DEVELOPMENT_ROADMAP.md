# Development Roadmap & Testing Strategy — Restora

**Document Status:** Living Roadmap — **Phases 0, 1, 2 & 4 Completed**  
**Rule Adherence:** Incremental phase execution only. Each phase begins with project/schema inspection, planning, and risk identification, and ends only after automated tests, regressions, and doc updates pass.

---

## 1. Current Baseline & Environment Notes

- **Completed Milestones:**
  - **Phase 0:** Blueprint & Specifications (`documentation/*.md`).
  - **Phase 1:** Monorepo foundation (`pnpm` workspaces, `packages/shared-types`, `packages/shared-validation`, `packages/api-client`), `apps/api` (Node + Express + TypeScript + Prisma + Argon2id + `jose` JWT + rotating refresh sessions + password reset foundation + RBAC + multi-tenant/branch/financial isolation + immutable `audit_logs` + OpenAPI/Swagger UI `/api/v1/docs` + Docker Compose/Nginx + Windows/Linux backup & restore scripts).
  - **Phase 2:** Responsive Desktop & Mobile Web Admin Panel (`apps/admin-web` using React + Vite + TS + Tailwind CSS + TanStack Query + React Router) plus supporting backend endpoints (`BranchStatus.ARCHIVED`, `notifications`, `/rbac/roles`, `/platform/dashboard`, `/platform/owners`, `/auth/profile`, `/auth/change-password`, `/auth/sessions`, branch lifecycle & user status endpoints).
- **Available Local Runtime:** Git `2.52.0`, Node `v24.16.0`, pnpm `10.33.0`, Docker `29.6.2` + Compose `v5.3.1`, Flutter `3.50.2` / Dart `3.14.2`, OpenJDK `21.0.12`, PostgreSQL `psql 18.1`.
- **Local Database Setup:**
  - Native Windows `postgresql-x64-18` runs on port `5432`; therefore Restora Docker Compose (`infrastructure/compose/docker-compose.dev.yml`) and local cluster (`.local/pgdata`) use port **`5433`** to prevent port collisions.
  - When Docker Desktop Linux Engine is started, use `pnpm docker:up`. Without Docker Desktop, a local PostgreSQL 18.1 cluster in `.local/pgdata` serves `restora_dev` & `restora_test` on `localhost:5433`.
- **Remaining Environment Pre-requisites Before Phase 5/9:**
  - Set `ANDROID_HOME` (pointing to `%LOCALAPPDATA%\Android\Sdk`) and run `flutter doctor` prior to Flutter Mobile phases.
  - Select and download the target regional `.osm.pbf` map file prior to self-hosted OSRM setup.

---

## 2. Phased Implementation Roadmap

### Phase 0 — Project Blueprint *(Completed)*
- 9 architectural, database, ER, API, RBAC, security, roadmap, and tech decision documents delivered under `documentation/`.

### Phase 1 — Restora Foundation *(Completed & Verified)*
- Monorepo bootstrap, `packages/*`, `infrastructure/*`, Prisma migrations (`init`, `security_constraints_and_triggers`), RBAC seed, Argon2id auth, rotating refresh tokens, password reset foundation, tenant/branch/financial isolation, immutable `audit_logs`, OpenAPI `/api/v1/docs`, backup/restore scripts.

### Phase 2 — Restora Admin Panel *(Completed & Verified)*
- Prisma migration `phase2_notifications_and_branch_archive` (`Notification` model + `BranchStatus.ARCHIVED`).
- Backend modules for operational Super Admin dashboard, restaurant/branch config, owner/staff management, branch activate/deactivate/archive, RBAC roles/permissions catalog, financial access grants list/issue/revoke, notifications, profile/password/sessions.
- Responsive `apps/admin-web` verified across desktop (`1280px`) and mobile (`375px`, `320px`) for `SUPER_ADMIN`, `BRANCH_OWNER`, and `KITCHEN_STAFF` roles.

### Phase 3+ — Upcoming Feature Phases
- Customer Management, Shared/Branch Menu Catalog & Public Customer PWA (`/r/:restaurantSlug`), Self-Hosted OSRM Delivery Pricing, Online/Walk-in/Advance Orders, UPI Verification, Kitchen KDS, Delivery Dispatch, Branch Financials/Inventory/HR/Payroll/P&L, and Flutter Mobile App (`apps/mobile`).
- **Pending Stakeholder Sign-Off:** Unresolved business rules `UD-01` through `UD-10` in `documentation/SRS.md`.

### Phase 9 — Restora Flutter Mobile App & Offline Sync
- Build `apps/mobile` (`flutter_riverpod`, `go_router`, `dio`, `drift` SQLite, `flutter_secure_storage`, `fl_chart`).
- Implement offline catalog/orders cache, `SyncOutbox` FIFO replay with `X-Idempotency-Key`, conflict quarantine UI, `fl_chart` branch KPIs, and **exact RBAC parity** with Admin Panel.
- **Exit Gate:** Flutter unit/widget/Drift tests pass; offline walk-in order + attendance + conflict-handling tests verified against local API; RBAC parity confirmed.

### Phase 10 — Backup/Restore Automation, Security Hardening & UAT Release Readiness
- Implement scheduled encrypted `pg_dump` + media backups (`BackupJob`), SHA-256 verification, and tested restore scripts.
- Execute full cross-surface Playwright E2E tests (`320px`, `375px`, `430px`, `768px`, `1024px`, `1280px`, `1440px+`), security penetration checks, performance profiling, and finalize deployment documentation.
- **Exit Gate:** Clean restore drill passed, zero failing tests, zero console/asset errors, all checklist items verified.

---

## 3. Comprehensive Testing & Quality Strategy

| Test Layer | Tooling | Scope & Mandatory Coverage |
| :--- | :--- | :--- |
| **Unit Tests** | `Vitest` (TS), `flutter test` (Dart) | Delivery fee formula edge cases (`0 km`, `3.3 km`, `3.4 km`, `50.0 km`, `50.1 km`), order status state machine, payroll math, recipe costing, money precision (`Decimal`). |
| **RBAC & Tenant Isolation Tests** | `Vitest` + `Supertest` | Exhaustive matrix testing every endpoint across `SUPER_ADMIN`, `BRANCH_OWNER` (Branch 1 vs Branch 2), `CrossBranchViewGrant` (must fail writes & all financials), `FinancialAccessGrant` (grant/expire/revoke), `KITCHEN_STAFF`, `DELIVERY_RIDER`, `CASHIER`, and unauthenticated calls. |
| **Database & Migration Tests** | `Prisma` + real PostgreSQL container | Composite FK rejection tests, `audit_logs` update/delete denial, RLS isolation checks, idempotency deduplication under concurrent requests. |
| **Routing & Payment Integrity Tests** | Integration tests + local OSRM test extract | Road distance vs Haversine verification, rule snapshot immutability after config change, rejection of COD online, rejection of screenshot auto-verify. |
| **Offline Sync Tests** | `flutter test` (Drift in-memory SQLite) + API integration | Offline queue persistence, duplicate-free replay, `409` state conflict resolution, `403` quarantine when user revoked offline. |
| **Responsive UI & E2E Tests** | `Playwright` (Web/PWA) + Flutter Widget/Integration tests | Verified layout at `320px`, `375px`, `430px`, `768px`, `1024px`, `1280px`, `1440px`; zero horizontal overflow; keyboard/WCAG 2.2 AA accessibility audit; full customer QR-to-kitchen-to-delivered flow. |
| **Backup & Restore Drills** | Docker + `backup.sh` / `restore.sh` | Automated checksum validation and full restore into clean verification database. |

---

## 4. Implementation Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation Strategy |
| :--- | :---: | :---: | :--- |
| **OSRM RAM Footprint on Local / Small VPS** | High | High | Use regional/state `.osm.pbf` extract instead of full-country dataset during development and size production VM RAM explicitly to OSRM + PostgreSQL working set (`UD` documented). |
| **Public OSM Tile / Nominatim Throttling** | Medium | Medium | Do not depend on public Nominatim for automated high-rate geocoding; support interactive map-pin + structured address entry cleanly, and plan self-hosted Photon/Nominatim for production scale. |
| **Prisma + PostgreSQL RLS Complexity** | Medium | High | Wrap tenant/branch DB operations in a single centralized `withTenantContext()` helper calling `SET LOCAL` inside `$transaction`, tested continuously in integration suites. |
| **Offline Mobile Sync Conflicts** | Medium | High | Restrict offline writes to safe additive/idempotent operations (`walk-in cash order`, `attendance`, `draft expense`, monotonic `kitchen step`); enforce `IdempotencyRecord` and conflict quarantine UI. |
| **Unresolved Business Rules Causing Rework** | High | Medium | Confirm `UD-01` through `UD-10` (delivery rounding, UPI-before-accept gating, shared menu authority, GST/taxes, advance order lead times) with stakeholder before implementing Phase 4/5. |
| **Android SDK Env Misconfiguration Locally** | Low | Medium | Detected `ANDROID_HOME` unset locally; configure env var and run `flutter doctor` before Phase 9 mobile builds. |

---

## 5. Implementation Progress Log

- **Phase 0 (Blueprint):** Completed.
- **Phase 1 (Foundation):** Completed (PostgreSQL + Prisma, Auth/RBAC, RLS, Audit Logs, Backup/Restore).
- **Phase 2 (Admin Panel):** Completed (`apps/admin-web`, multi-role desktop & mobile UI).
- **Phase 4 (Restaurant Management Modules):** Completed (Dashboard, Daily Sales, Expenses, Staff, Attendance, Payroll, Inventory, Suppliers/Purchases, Recipes/Costing, Single-Branch Financial Reports).
- **Phase 5 (Customer Ordering PWA):** Completed (`apps/customer-pwa`, OSRM road-distance delivery calculation, dynamic `/:restaurantSlug` routing, UPI QR + Intent + UTR claim, live order tracking, PWA manifest & Workbox service worker with `NetworkOnly` for sensitive endpoints).
- **Phase 6 (Order Processing, UPI, Kitchen & Delivery):** Completed (manual UPI verification, Google Pay / PhonePe / Paytm / generic UPI links, strict monotonic order workflow, own-branch Kitchen Display Queue, manual Porter/Rapido/Uber dispatch, advance order reminders, auditable corrections, branch notifications, and user-initiated WhatsApp share links).
