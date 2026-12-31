# Restora — Staging Environment Variables

Never commit real staging secrets, passwords, or private keys to GitHub.

## 1. Backend API (`apps/api` on Staging VM `.env`)
```env
NODE_ENV=production
APP_NAME=restora-api-staging
API_PORT=4000
LOG_LEVEL=info

POSTGRES_DB=restora_staging
POSTGRES_USER=restora_staging_owner
POSTGRES_PASSWORD=<GENERATE_STRONG_32_CHAR_PASSWORD>
DATABASE_URL=postgresql://restora_staging_owner:<PASSWORD>@postgres:5432/restora_staging?schema=public

JWT_ACCESS_SECRET=<GENERATE_64_HEX_CHARS_WITH_OPENSSL_RAND>
JWT_ACCESS_TTL_SECONDS=900
JWT_ISSUER=restora-api-staging
JWT_AUDIENCE=restora-clients

REFRESH_TOKEN_TTL_DAYS=14
COOKIE_SECURE=true
COOKIE_SAME_SITE=none
CORS_ALLOWED_ORIGINS=https://<admin-pages-subdomain>.pages.dev,https://<pwa-pages-subdomain>.pages.dev

RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX_REQUESTS=120
AUTH_RATE_LIMIT_MAX=15

OSRM_BASE_URL=http://osrm:5000
BACKUP_DIR=/backups
```

> **Note on `COOKIE_SAME_SITE=none`:** Required when Admin Panel (`*.pages.dev`) and API (`*.duckdns.org`) are on different domains so `HttpOnly` refresh cookies work in Android Chrome over HTTPS.

## 2. Cloudflare Pages Build Variables
- **Admin Panel (`apps/admin-web`):**
  - Build command: `pnpm --filter @restora/shared-types build && pnpm --filter @restora/shared-validation build && pnpm --filter @restora/api-client build && pnpm --filter @restora/admin-web build`
  - Output directory: `apps/admin-web/dist`
  - Env var: `VITE_API_BASE_URL=https://<staging-api-domain>/api/v1`
- **Customer PWA (`apps/customer-pwa`):**
  - Build command: `pnpm --filter @restora/shared-types build && pnpm --filter @restora/shared-validation build && pnpm --filter @restora/customer-pwa build`
  - Output directory: `apps/customer-pwa/dist`
  - Env var: `VITE_API_BASE_URL=https://<staging-api-domain>`
