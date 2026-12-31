# Restora — Multi-Restaurant & Multi-Branch Management Platform

Restora is a production-oriented, multi-tenant restaurant management platform supporting independent restaurants, unlimited dynamic branches, strict financial privacy, customer QR/URL ordering (PWA), OSRM road-distance delivery pricing, manual UPI verification, Kitchen Display Queue, and manual delivery partner dispatch.

---

## Architecture & Monorepo Structure

```text
Rest_Ora/
├── apps/
│   ├── api/                 # Node.js + Express + TypeScript + Prisma REST API
│   ├── admin-web/           # React + Vite + Tailwind Admin Panel (desktop & mobile)
│   ├── customer-pwa/        # React + Vite + Workbox PWA (/:restaurantSlug)
│   └── mobile/              # Flutter app placeholder (planned)
├── packages/
│   ├── shared-types/        # Shared TypeScript contracts & RBAC permission definitions
│   ├── shared-validation/   # Shared Zod validation schemas
│   └── api-client/          # Typed HTTP client with refresh/cookie handling
├── infrastructure/
│   ├── compose/             # Docker Compose base, dev, and prod configurations
│   ├── docker/              # API Dockerfile
│   ├── nginx/               # Nginx dev & prod HTTPS reverse proxy configs
│   ├── osrm/                # Self-hosted OSRM map preparation scripts & guide
│   └── postgres/            # PostgreSQL init, backup, and restore scripts
├── documentation/           # SRS, Architecture, DB Design, API Spec, Manuals, Reports
└── tests/                   # Playwright E2E suites (Admin Panel & Customer PWA)
```

---

## Prerequisites

- **Node.js** `>= 22.0.0`
- **pnpm** `>= 10.0.0`
- **PostgreSQL** `17+` (or Docker Compose)
- **Docker** (optional for local Compose & self-hosted OSRM)

---

## Quick Local Setup

1. **Install dependencies:**
   ```bash
   pnpm install
   ```

2. **Configure environment:**
   ```bash
   cp .env.example .env
   ```
   Update `DATABASE_URL`, `JWT_ACCESS_SECRET` (min 32 chars), and `SEED_SUPER_ADMIN_PASSWORD` in `.env`.

3. **Build shared packages:**
   ```bash
   pnpm -r --workspace-concurrency=1 build
   ```

4. **Run database migrations & seed RBAC catalog:**
   ```bash
   pnpm prisma:generate
   pnpm prisma:migrate
   pnpm prisma:seed
   ```

5. **Start development servers:**
   - API (`:4000`): `pnpm dev:api`
   - Admin Panel (`:5173`): `pnpm --filter @restora/admin-web dev`
   - Customer PWA (`:5174`): `pnpm --filter @restora/customer-pwa dev`

---

## Testing & Verification

- **API & Security Integration Tests (Vitest):**
  ```bash
  pnpm --filter @restora/api test
  ```
- **Typecheck & Build:**
  ```bash
  pnpm -r typecheck
  pnpm -r --workspace-concurrency=1 build
  ```
- **Playwright E2E Tests:**
  ```bash
  pnpm exec playwright test
  ```

---

## Documentation

- [System Requirements Specification](documentation/SRS.md)
- [Architecture](documentation/ARCHITECTURE.md)
- [Database Design](documentation/DATABASE_DESIGN.md) & [ER Diagram](documentation/ER_DIAGRAM.md)
- [API Specification](documentation/API_SPECIFICATION.md)
- [Role & Permission Matrix](documentation/ROLE_PERMISSION_MATRIX.md)
- [Security Plan](documentation/SECURITY_PLAN.md) & [Security Checklist](documentation/SECURITY_CHECKLIST.md)
- [Production Deployment Guide](documentation/DEPLOYMENT_GUIDE.md)
- [User Manual](documentation/USER_MANUAL.md)
- [Final Testing Report](documentation/FINAL_TESTING_REPORT.md)
