# Restora — Deployment & Hosting Plan

## 1. Realistic Self-Hosted & Free/Low-Cost Options
- **Local Development:** Docker Compose (`postgres:17`, `api`, `nginx`) or local PostgreSQL + Vite dev servers.
- **Production Deployment:** Single Linux VPS (e.g., 4–8 GB RAM, 2–4 vCPU, NVMe SSD) running `docker-compose.base.yml` + `docker-compose.prod.yml`.
- **Important Limitations of Free Tiers:** Free cloud tiers typically lack persistent RAM for OSRM regional graphs (~1–3 GB RAM for state extracts), sleep on inactivity (breaking kitchen/order polling), or impose strict DB connection/storage caps. Production hosting must be selected only after verifying RAM, public static IP (no CGNAT), ports `80`/`443` reachability, domain DNS, and off-site backup storage.

## 2. Network & Security Topology
- Only **Nginx** (`80` → `443` HTTPS) is exposed publicly.
- **PostgreSQL (`5432`)**, **API (`4000`)**, **OSRM (`5000`)**, and **`pg_backup`** run exclusively inside `restora_internal` bridge network.
- TLS certificates (`fullchain.pem`, `privkey.pem`) mounted at `/etc/nginx/certs/`.

## 3. Migrations, Rollback & Monitoring
- **Migrations:** Run `pnpm exec prisma migrate deploy` before rolling API container updates.
- **Health Checks:** `GET /api/v1/health` verifies database connectivity (`SELECT 1`); Docker healthcheck probes every `15s`.
- **Logging:** Structured Pino JSON logs with `requestId` correlation and Docker `json-file` rotation (`max-size`, `max-file`).
- **Rollback:** Take a pre-deploy `pg_dump` backup, pin previous image/Git tag, and restore via `restore.sh`/`restore.ps1` if a schema migration must be reverted.
