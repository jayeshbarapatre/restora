# Restora — System Architecture

## 1. High-Level Architecture
All three client applications communicate over HTTPS (terminated at Nginx) with a single modular TypeScript REST API (`apps/api`) backed by PostgreSQL + Prisma and a self-hosted OSRM road-routing container.

```mermaid
flowchart LR
  Admin["Admin Panel\n(React + Vite PWA/Web)"] -->|HTTPS /api/v1| Nginx["Nginx Reverse Proxy\n(TLS 1.2/1.3)"]
  PWA["Customer Ordering PWA\n(React + Workbox)"] -->|HTTPS /api/v1/public| Nginx
  Mobile["Flutter Mobile App\n(Android / iOS + Drift)"] -->|HTTPS /api/v1| Nginx

  Nginx --> API["Restora REST API\n(Node.js + Express + TS)"]
  API -->|Prisma + SET LOCAL RLS| PG[("PostgreSQL 17/18\n(Internal Network Only)")]
  API -->|Road Distance HTTP| OSRM["Self-Hosted OSRM\n(OpenStreetMap Data)"]
  Backup["pg_backup Cron"] -->|pg_dump + SHA-256| PG
```

## 2. Multi-Tenant & Branch Isolation Model
1. **Middleware Enforcement:** `AuthMiddleware` resolves `user`, `assignments`, `crossBranchViewGrants`, and `financialAccessGrants` from the database—never trusting client-supplied `restaurantId` or `branchId` without verifying an active grant/assignment.
2. **Database RLS Defense-in-Depth:** `withTenantScope()` wraps queries in a PostgreSQL transaction and executes `SET LOCAL app.user_id`, `app.restaurant_id`, `app.branch_id`, and `app.has_financial_access` so pooled connections never leak tenant context.
3. **Composite Foreign Keys:** Child branch tables reference `branches(restaurant_id, id)` so cross-tenant branch linking is impossible at the database constraint level.

## 3. Application Layering
- **API (`apps/api`):** Modular routers (`auth`, `rbac`, `platform`, `restaurants`, `branches`, `operations`, `delivery`, `public-ordering`, `orders`, `notifications`, `audit-logs`), Zod validation middleware, centralized `AppError` handler, Pino structured logging.
- **Shared Packages (`packages/*`):**
  - `@restora/shared-types`: Canonical TypeScript DTOs, enums, and `PERMISSION_DEFINITIONS`.
  - `@restora/shared-validation`: Shared Zod schemas used by backend and frontends.
  - `@restora/api-client`: Fetch wrapper with automatic token refresh & idempotency headers.
- **Admin Web (`apps/admin-web`):** Lazy-loaded pages, React Query state, responsive desktop sidebar + mobile drawer.
- **Customer PWA (`apps/customer-pwa`):** Dynamic `/:restaurantSlug` routing, localStorage cart per restaurant, Workbox `NetworkOnly` for sensitive endpoints (`/orders`, `/delivery-quote`, `/upi-claim`).
