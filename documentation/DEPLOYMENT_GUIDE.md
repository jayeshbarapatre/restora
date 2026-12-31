# Restora — Production Deployment & Recovery Guide

## 1. Prerequisites & Hosting Selection
Do **not** commit to a production hosting provider until you verify:
- Server RAM & CPU (minimum **4 GB RAM / 2 vCPU** if co-hosting PostgreSQL + API + regional OSRM extract; **8 GB RAM** recommended for multi-state OSRM).
- Public static IP / domain with ports `80` and `443` open (verify ISP does not block inbound HTTPS).
- Off-site backup storage availability.

**Critical rule:** Never expose PostgreSQL (`5432`) or OSRM (`5000`) directly to the public internet. Only Nginx (`80`/`443`) binds public ports.

---

## 2. Build Frontend Assets
Before starting production containers, build the Admin Panel and Customer PWA static bundles:
```bash
pnpm install --frozen-lockfile
pnpm -r --workspace-concurrency=1 build
```
Outputs mounted by Nginx:
- Admin Panel: `apps/admin-web/dist` → served at `/admin/`
- Customer PWA: `apps/customer-pwa/dist` → served at `/` (`/:restaurantSlug`)

---

## 3. Environment Configuration (`.env`)
Set strong, unique production secrets in `.env` (never commit `.env`):
- `NODE_ENV=production`
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
- `JWT_ACCESS_SECRET` (minimum 32 random characters)
- `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=lax`
- `CORS_ALLOWED_ORIGINS=https://your-domain.com`
- `OSRM_BASE_URL=http://osrm:5000`

---

## 4. Self-Hosted OSRM Map Data
Prepare the OpenStreetMap road graph (e.g., Gujarat extract from Geofabrik):
```bash
cd infrastructure/osrm
./prepare-osrm.sh
```
This populates `infrastructure/osrm/osrm-data/region-latest.osrm*` used by the `osrm` service.

---

## 5. TLS Certificates & Nginx HTTPS
Place your TLS certificate and private key (e.g. Let's Encrypt) at `/etc/nginx/certs/fullchain.pem` and `/etc/nginx/certs/privkey.pem` and mount them into `nginx` in `infrastructure/compose/docker-compose.prod.yml`.
Nginx (`infrastructure/nginx/nginx.prod.conf`) enforces:
- HTTP (`80`) → HTTPS (`443`) `301` redirect
- TLSv1.2 / TLSv1.3, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`
- `Cache-Control: no-store` on `/api/` and `sw.js`

---

## 6. Start Production Stack & Run Migrations
```bash
docker compose -f infrastructure/compose/docker-compose.base.yml -f infrastructure/compose/docker-compose.prod.yml --env-file .env up -d --build
docker compose -f infrastructure/compose/docker-compose.base.yml -f infrastructure/compose/docker-compose.prod.yml exec api pnpm exec prisma migrate deploy
```
Verify health:
```bash
curl -f https://your-domain.com/api/v1/health
```

---

## 7. Automated Backups & Disaster Recovery
- **Automated backups:** `pg_backup` in `docker-compose.prod.yml` runs `pg_dump --format=custom` every 24h, writes a `.sha256` checksum, and prunes backups older than 30 days.
- **Manual backup:**
  - Linux: `./infrastructure/postgres/backup.sh`
  - Windows: `.\infrastructure\postgres\backup.ps1 -DatabaseUrl $env:DATABASE_URL`
- **Restore procedure (checksum-verified):**
  - Linux: `./infrastructure/postgres/restore.sh <dump-file> --confirm`
  - Windows: `.\infrastructure\postgres\restore.ps1 -BackupFile <dump-file> -TargetDatabaseUrl <url> -Confirm`
  - Always verify row counts on `restaurants`, `branches`, `orders`, and `audit_logs` before switching traffic back.
