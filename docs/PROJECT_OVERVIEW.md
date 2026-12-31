# Restora — Project Overview

## 1. Vision & Product Summary
**Restora** is a multi-tenant restaurant management SaaS platform built for independent multi-branch restaurant businesses. It unifies operations, financial accounting, kitchen execution, direct customer online ordering, and manual delivery dispatch under a single shared backend and PostgreSQL database.

### Applications
1. **Restora Admin Panel (`apps/admin-web`):** React + Vite + TypeScript + Tailwind CSS responsive dashboard for desktop and mobile browsers.
2. **Restora Customer Ordering PWA (`apps/customer-pwa`):** React + Vite + TypeScript + Workbox PWA opened via restaurant-specific URL or QR code (e.g., `/prabhu-egg-center`) with zero required app installation.
3. **Restora Mobile App (`apps/mobile`):** Flutter + Dart + SQLite/Drift application for Android and iOS (planned; currently placeholder `README.md` in repository).

## 2. Core Architectural Principles
- **Multi-Tenant & Multi-Branch Isolation:** Every restaurant is an isolated tenant; every restaurant supports unlimited dynamically created branches.
- **Strict Financial Privacy:** Super Admin (Jayesh) manages platform/operational metadata and **cannot** view private branch financials without an explicit, time-bound, revocable `FinancialAccessGrant`.
- **No Consolidated Financial Reports:** Branch owners see only their own branch's financials. Cross-branch access requires explicit authorization, is strictly view-only, and never exposes financial reports.
- **Zero Mandatory Paid SaaS:** Built on open-source software (Node.js, Express, PostgreSQL, Prisma, React, Flutter, Docker, Nginx, OpenStreetMap + self-hosted OSRM).

## 3. First Client: Prabhu Egg Center
- **Three Independent Branches (No Central HQ):**
  - Branch 1 Owner: **Dhruv**
  - Branch 2 Owner: **Nitin**
  - Branch 3 Owner: **Dad**
- All three are **Branch Owners** (not managers) with separate accounts, passwords, UPI IDs, QR codes, operations, and financial records.
- Base menu items and prices are shared at restaurant level, while branch-level availability and price overrides are supported dynamically.
- Missing branch specifics (addresses, GPS coordinates, UPI VPAs, QR codes, photos, opening hours) are tracked in [OPEN_QUESTIONS_AND_PENDING_CONFIGURATION.md](OPEN_QUESTIONS_AND_PENDING_CONFIGURATION.md) and **not invented**.

## 4. Existing Repository State
As of this Phase 0 audit on branch `main`:
- Backend API (`apps/api`), Admin Panel (`apps/admin-web`), Customer PWA (`apps/customer-pwa`), shared packages (`packages/*`), Docker/Nginx/OSRM/Postgres infrastructure (`infrastructure/*`), and Playwright/Vitest suites (`tests/`, `apps/api/tests/`) are implemented.
- Flutter Mobile App (`apps/mobile`) is not yet implemented and local Android SDK 36 / BuildTools are not installed.
