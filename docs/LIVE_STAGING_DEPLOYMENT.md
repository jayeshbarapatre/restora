# Restora — Live Staging Deployment Plan (₹0 Free Tier)

## 1. Purpose
Deploy a public HTTPS staging environment of Restora so you can test on a **physical Android phone** via:
1. **Android Chrome:** Admin Panel + Customer Ordering PWA.
2. **Android APK:** Restora Flutter Mobile App connected to the exact same staging API and PostgreSQL database.

## 2. Recommended ₹0 Free Hosting Architecture

| Component | Recommended Free Option | Cost | Why / Notes |
| :--- | :--- | :--- | :--- |
| **Admin Panel (`apps/admin-web`)** | **Cloudflare Pages (Free)** | ₹0 | Unlimited bandwidth, automatic HTTPS, GitHub integration; requires `VITE_API_BASE_URL` env var support. |
| **Customer PWA (`apps/customer-pwa`)** | **Cloudflare Pages (Free)** | ₹0 | Automatic HTTPS required for PWA Service Worker & `beforeinstallprompt`. |
| **Backend API + PostgreSQL + Nginx + OSRM** | **Oracle Cloud Infrastructure (OCI) Always Free VM** | ₹0 | Ampere A1 ARM (`VM.Standard.A1.Flex`, up to 4 OCPU / 24 GB RAM Always Free) or AMD `VM.Standard.E2.1.Micro` (1 GB RAM) with static public IPv4. |
| **Free Domain / TLS for Backend IP** | **DuckDNS (`*.duckdns.org`) + Let's Encrypt** | ₹0 | Provides a free HTTPS domain (`restora-staging.duckdns.org`) so `COOKIE_SECURE=true` and `SameSite=None` work cleanly from Cloudflare Pages. |

### Alternative Free Options (If OCI Always Free Capacity Is Unavailable)
- **Option B:** **Koyeb / Render Free Web Service** for `apps/api` + **Neon / Supabase Free PostgreSQL** (500 MB free, no auto-expiration like Render Free PG).
  - *Limitations:* Koyeb/Render free web instances sleep after ~15 min inactivity (cold start 30–50s), and **512 MB RAM cannot host OSRM** (OSRM would need a separate micro-VM or remain disabled on pure PaaS free tier, causing `503 ROUTING_SERVICE_UNAVAILABLE` on delivery quotes).

## 3. OCI Always Free Cost Control & Firewall Rules
- Select **only** shapes explicitly badged **Always Free-eligible** (`VM.Standard.A1.Flex` within 4 OCPU / 24 GB RAM / 200 GB block volume total, or `VM.Standard.E2.1.Micro`).
- **Do not** enable OCI Autonomous DB paid tiers or paid Load Balancers.
- **VCN Security List (Ingress):** Allow **only** TCP `22` (SSH restricted to your IP), `80` (ACME/redirect), `443` (HTTPS). **Never open `5432` (PostgreSQL), `4000` (API), or `5000` (OSRM) publicly.**
- **OSRM Sizing:** Use a regional `.osm.pbf` extract (e.g., Gujarat ~150 MB `.osm.pbf`, ~600 MB–1.2 GB RAM) — fits comfortably on `VM.Standard.A1.Flex` (4–12 GB RAM), **not** on 1 GB `E2.1.Micro`.

## 4. Pre-Deployment Code Fixes Required
1. Wire `import.meta.env.VITE_API_BASE_URL` into `apps/admin-web/src/lib/api.ts` and `apps/customer-pwa/src/lib/api.ts` (currently hardcoded to relative `/api/v1`).
2. Restrict `restaurant.profile:manage` so `BRANCH_MANAGER` and `BRANCH_ACCOUNTANT` cannot edit restaurant-level settings.
3. Rotate all staging passwords and create synthetic-only test data (never real customer PII or real bank UPI IDs).
