# Restora — Staging Database & Backup Procedure

## 1. Isolation Rule
- Staging uses a **dedicated database** (`restora_staging`), completely separate from local dev (`restora_dev`) and any future production DB.
- Populate with **synthetic test data only** (synthetic phone numbers, dummy addresses, test UPI VPAs such as `test.dhruv@upi`).

## 2. Safe Migration Workflow (Mandatory Before Any `prisma migrate deploy`)
1. **Create Backup:**
   ```bash
   docker exec restora-postgres pg_dump --format=custom --blobs --no-owner --no-privileges -U "$POSTGRES_USER" -d restora_staging -f /tmp/pre_migrate.dump
   ```
2. **Generate SHA-256 Checksum:**
   ```bash
   sha256sum /backups/pre_migrate.dump > /backups/pre_migrate.dump.sha256
   ```
3. **Test Restore on Copy:**
   Restore into `restora_staging_verify`, compare table row counts (`restaurants`, `branches`, `orders`, `audit_logs`), then drop `restora_staging_verify`.
4. **Apply Migration & Verify Counts:**
   Run `prisma migrate deploy` on `restora_staging` and re-check existing test order counts remain intact.

## 3. Automated Backups & Security
- `pg_backup` runs daily inside `restora_internal` network and retains 30 days of `.dump` + `.sha256` files.
- Backups are stored **off-GitHub** inside the private Docker volume `/backups` (never exposed over HTTP/Nginx and never committed to Git).
