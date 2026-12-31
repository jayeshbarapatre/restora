# Restora — Backup & Disaster Recovery Plan

## 1. Automated & Manual Backup Strategy
- **Automated Daily Backups (`pg_backup` service):** Runs `pg_dump --format=custom --blobs --no-owner --no-privileges` every 24h inside `docker-compose.prod.yml`, writes a `.sha256` checksum, and prunes backups older than 30 days.
- **On-Demand Scripts:** `infrastructure/postgres/backup.sh` (Linux) and `infrastructure/postgres/backup.ps1` (Windows).
- **Off-Site Replication:** Copy `.dump` and `.sha256` files off-host (e.g., encrypted S3-compatible bucket or secondary storage) so single-server disk failure does not destroy backups.

## 2. Restore & Verification Procedure
1. Verify SHA-256 checksum (`restore.sh` / `restore.ps1 -Confirm` enforces this automatically).
2. Restore into a clean verification database first (`pg_restore --clean --if-exists --no-owner --no-privileges`).
3. Verify critical table counts (`restaurants`, `branches`, `orders`, `audit_logs`) and run `SELECT 1` health check before switching production traffic.

## 3. Data Retention & Export
- Audit logs are immutable and retained for compliance.
- Branch-scoped operational & financial exports require explicit owner/financial authorization (`reports.operational:export`, `reports.financial:export`).
