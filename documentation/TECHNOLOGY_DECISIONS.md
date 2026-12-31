# Technology Decisions & Dependency Register — Restora

**Document Status:** Phase 0 Blueprint (Awaiting Approval)  
**Compliance Mandate:** Strictly free and open-source technologies. Zero mandatory paid APIs, paid SaaS subscriptions, or Google Maps API.

---

## 1. Core Stack Decisions

| Layer | Chosen Technology | License | Why Chosen | Alternatives Considered & Rejected |
| :--- | :--- | :--- | :--- | :--- |
| **Package Manager & Monorepo** | `pnpm` Workspaces (v10.33.0 installed) | MIT | Fast disk-efficient linking for shared TS packages (`shared-types`, `shared-validation`, `api-client`) across `api`, `admin-web`, `customer-pwa`. | Turborepo/Nx (optional later if build graph grows; plain `pnpm` suffices cleanly initially). |
| **Backend Runtime & Framework** | Node.js `24 LTS` + Express `4/5` + TypeScript `5.x` | MIT | Explicitly mandated by Master Prompt; mature ecosystem, simple modular middleware for strict RBAC/tenant enforcement. | NestJS (heavier DI boilerplate than needed); Fastify (Express mandated). |
| **Database** | PostgreSQL `17/18` (`psql 18.1` available locally) | PostgreSQL License | ACID guarantees, `NUMERIC(12,2)` exact financial arithmetic, composite FKs, JSONB snapshots, Row-Level Security (RLS). | MySQL (weaker RLS/JSONB tooling); NoSQL (unfit for financial/inventory ledgers). |
| **ORM & Migrations** | Prisma ORM | Apache-2.0 | Mandated by Master Prompt; strong TypeScript safety, deterministic SQL migrations (`prisma migrate`). | TypeORM / Drizzle (Prisma mandated). |
| **Web Frontend (Admin & Customer PWA)** | React `19` + Vite `6` + TypeScript + Tailwind CSS `3/4` | MIT | Mandated by Master Prompt; fast bundle builds, small Customer PWA payload, shared UI/token discipline. | Next.js (unnecessary SSR complexity for authenticated Admin & client-first PWA). |
| **Mobile App** | Flutter `3.50.2` + Dart `3.14.2` | BSD-3-Clause | Mandated by Master Prompt; single codebase Android & iOS with native performance. | React Native (Flutter mandated). |
| **Mobile Local DB & Charts** | `drift` (SQLite) + `fl_chart` | MIT | Mandated by Master Prompt; type-safe reactive SQLite queries, transactional outbox, zero-cost charting. | Hive/Isar (less relational integrity for outbox & multi-table sync). |
| **Routing & Road Distance** | OpenStreetMap + Self-Hosted **OSRM** (`osrm-backend`) | BSD-2-Clause / ODbL | Mandated by Master Prompt; real road-network routing without Google Maps API or per-request SaaS fees. | Google Maps Distance Matrix (explicitly prohibited); Haversine straight-line (prohibited by §8). |
| **Infrastructure & Ingress** | Docker Compose (`v5.3.1`) + Nginx | Apache-2.0 / BSD-2-Clause | Mandated by Master Prompt; reproducible local-to-VPS deployment, TLS termination, static serving. | Kubernetes (overkill for initial single/few-node deployment). |

---

## 2. Backend Free & Open-Source Dependencies

| Package | License | Purpose |
| :--- | :--- | :--- |
| `express`, `cors`, `helmet`, `compression` | MIT | HTTP server, CORS allowlisting, security headers, gzip/brotli compression. |
| `@prisma/client`, `prisma` | Apache-2.0 | PostgreSQL client & schema migrations. |
| `zod` | MIT | Runtime request/response/env schema validation (shared with web frontends). |
| `argon2` (or `@node-rs/argon2`) | MIT / Apache-2.0 | OWASP-recommended **Argon2id** password hashing (memory-hard against GPU cracking). |
| `jsonwebtoken` (or `jose`) | MIT | Short-lived JWT signing/verification (`jose` supports modern WebCrypto & EdDSA cleanly). |
| `cookie-parser` | MIT | Parsing `HttpOnly` refresh cookies for Admin Panel & Customer tracking sessions. |
| `express-rate-limit` | MIT | Brute-force & checkout/quote abuse protection. |
| `pino`, `pino-http` | MIT | Low-overhead structured JSON logging with built-in sensitive-field redaction. |
| `qrcode` | MIT | Server/client deterministic UPI QR SVG/PNG generation (`upi://pay?...`). |
| `multer` (with strict MIME/magic-byte check) | MIT | Menu photo uploads with size limits & sanitization. |
| `node-cron` (or lightweight DB-backed poller) | ISC / MIT | Advance order reminder checks and scheduled backup orchestration without paid queue services. |
| `decimal.js` | MIT | Exact arbitrary-precision arithmetic alongside PostgreSQL `NUMERIC` for pricing, payroll, P&L. |
| `vitest` + `supertest` | MIT | Fast TypeScript unit, RBAC security, and REST API integration tests. |

---

## 3. Frontend Web (Admin Panel & Customer PWA) Free & Open-Source Dependencies

| Package | License | Purpose |
| :--- | :--- | :--- |
| `react`, `react-dom`, `react-router-dom` | MIT | Core UI rendering and SPA routing. |
| `@tanstack/react-query` | MIT | Branch-keyed caching, background refetch, loading/error states, optimistic updates. |
| `lucide-react` | ISC | Clean, lightweight vector icons. |
| `leaflet` + `react-leaflet` | BSD-2-Clause / Hippocratic | Interactive OpenStreetMap delivery address pin picker in Customer PWA & branch coordinate picker in Admin Panel. |
| `qrcode.react` | ISC | Lightweight UPI QR code display in Customer PWA & Walk-in POS checkout. |
| `vite-plugin-pwa` | MIT | Offline app shell & installable web manifest for Customer PWA (and Admin Panel offline fallback). |
| `playwright` (dev/test) | Apache-2.0 | Multi-breakpoint responsive UI & E2E user journey testing. |

---

## 4. Flutter Mobile App Free & Open-Source Dependencies

| Package | License | Purpose |
| :--- | :--- | :--- |
| `flutter_riverpod` | MIT | Compile-safe, testable state management and permission providers. |
| `go_router` | BSD-3-Clause | Declarative role-guarded navigation matching Admin Panel module structure. |
| `dio` | MIT | REST client with request/response logging, correlation IDs, and automatic token refresh interceptor. |
| `drift`, `sqlite3_flutter_libs`, `path_provider` | MIT | Reactive SQLite persistence for offline catalog, orders, and `SyncOutbox`. |
| `flutter_secure_storage` | BSD-3-Clause | Encrypted token storage using Android Keystore / iOS Keychain. |
| `fl_chart` | MIT | Mandated mobile charts for branch KPIs & daily sales trends. |
| `connectivity_plus` | BSD-3-Clause | Network state monitoring to trigger offline outbox sync cleanly. |
| `mobile_scanner` (optional) | BSD-3-Clause | Free open-source QR scanner if staff scan customer order/table QRs. |
| `uuid` | MIT | Client-generated UUID v4 `idempotencyKey` and `clientSyncId`. |
| `intl` | BSD-3-Clause | INR currency formatting (`₹`) and `Asia/Kolkata` date/time formatting. |

---

## 5. Key Architectural Trade-Offs & Decisions Log

### ADR-001: Modular Monolith vs Microservices
- **Decision:** Modular Monolith (`apps/api`) + Dedicated Worker entry point sharing one Prisma codebase.
- **Rationale:** Order placement, kitchen ticket creation, inventory deduction, and audit logging require single-transaction ACID consistency. Microservices add distributed transaction complexity and RAM overhead unsuitable for lean local/VPS deployments.

### ADR-002: Shared PostgreSQL Schema + RLS vs Database-per-Tenant
- **Decision:** Single PostgreSQL database with mandatory `restaurant_id` / `branch_id` columns + composite FKs + RLS policies.
- **Rationale:** Supports unlimited restaurants and unlimited branches dynamically without runtime database provisioning delays or schema drift.

### ADR-003: Single-Branch Financial Query Isolation
- **Decision:** Financial endpoints (`daily-sales`, `expenses`, `payroll`, `purchases`, `pnl`, `reports`) accept strictly a single `branchId` and never expose cross-branch sums.
- **Rationale:** Enforces Master Prompt §4 (*"Owners see their own branch financial records only"*, *"No consolidated financial reports"*).

### ADR-004: Argon2id for Password Hashing
- **Decision:** Argon2id (`argon2` / `@node-rs/argon2`) as primary password hashing algorithm; `bcrypt` retained only as an approved fallback if a target architecture lacks Argon2 native bindings.
- **Rationale:** Argon2id provides superior resistance against GPU/ASIC cracking while explicitly allowed by Master Prompt §2.

### ADR-005: Self-Hosted OSRM + OpenStreetMap vs Paid Routing APIs
- **Decision:** Self-hosted OSRM container using regional `.osm.pbf` data for road-distance calculation, paired with Leaflet on the frontend.
- **Rationale:** Satisfies Master Prompt §3 (no paid APIs, no Google Maps) and §8 (road distance, not straight-line).
- **Operational Constraint / Risk:** Public OSM tile servers (`tile.openstreetmap.org`) and public Nominatim endpoints have strict fair-use rate limits and disallow heavy production geocoding/tile scraping. For production scaling, address geocoding should use a self-hosted **Photon** / **Nominatim** container or purely interactive map-pin + structured text address entry without third-party SaaS dependency (recorded as an open operational decision).

### ADR-006: Free Notification Delivery Mechanism
- **Decision:** Use in-app notification feed + Web Push (standard VAPID Web Push API, zero cost) / SSE + local Flutter notifications rather than paid SMS/WhatsApp BSPs or proprietary push gateways where avoidable.
- **Note:** Android native background push when app is terminated normally relies on FCM (free tier, though Google service); for pure open-source push/alerting when the app is active or polled, SSE/WebSocket + periodic WorkManager sync works with zero proprietary dependencies. Record final push transport decision prior to Notification Phase.
