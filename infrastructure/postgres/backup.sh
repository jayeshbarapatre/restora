#!/usr/bin/env bash
set -euo pipefail

# Restora PostgreSQL Backup Script (Linux / macOS / Container)
# Usage: DATABASE_URL=... BACKUP_DIR=./backups ./infrastructure/postgres/backup.sh

BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "${BACKUP_DIR}"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL must be set." >&2
  exit 1
fi

DUMP_FILE="${BACKUP_DIR}/restora_${TIMESTAMP}.dump"
CHECKSUM_FILE="${DUMP_FILE}.sha256"

pg_dump --format=custom --blobs --no-owner --no-privileges --dbname="${DATABASE_URL}" --file="${DUMP_FILE}"

if [[ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]]; then
  ENC_FILE="${DUMP_FILE}.enc"
  openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -pass env:BACKUP_ENCRYPTION_PASSPHRASE -in "${DUMP_FILE}" -out "${ENC_FILE}"
  rm -f "${DUMP_FILE}"
  DUMP_FILE="${ENC_FILE}"
  CHECKSUM_FILE="${DUMP_FILE}.sha256"
fi

sha256sum "${DUMP_FILE}" > "${CHECKSUM_FILE}"
echo "Backup created: ${DUMP_FILE}"
echo "Checksum saved: ${CHECKSUM_FILE}"
