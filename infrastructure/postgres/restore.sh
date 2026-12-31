#!/usr/bin/env bash
set -euo pipefail

# Restora PostgreSQL Restore Script (Linux / macOS / Container)
# Usage: TARGET_DATABASE_URL=... ./infrastructure/postgres/restore.sh <backup_file> [--confirm]

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup_file> [--confirm]" >&2
  exit 1
fi

BACKUP_FILE="$1"
CONFIRM_FLAG="${2:-}"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"

if [[ "${CONFIRM_FLAG}" != "--confirm" ]]; then
  echo "ERROR: Destructive operation. Re-run with --confirm to restore into TARGET_DATABASE_URL." >&2
  exit 1
fi

if [[ -z "${TARGET_DATABASE_URL:-}" ]]; then
  echo "ERROR: TARGET_DATABASE_URL must be set." >&2
  exit 1
fi

if [[ ! -f "${BACKUP_FILE}" || ! -f "${CHECKSUM_FILE}" ]]; then
  echo "ERROR: Backup file or checksum file missing." >&2
  exit 1
fi

sha256sum -c "${CHECKSUM_FILE}"

RESTORE_SOURCE="${BACKUP_FILE}"
TEMP_DECRYPTED=""

cleanup() {
  if [[ -n "${TEMP_DECRYPTED}" && -f "${TEMP_DECRYPTED}" ]]; then
    rm -f "${TEMP_DECRYPTED}"
  fi
}
trap cleanup EXIT

if [[ "${BACKUP_FILE}" == *.enc ]]; then
  if [[ -z "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]]; then
    echo "ERROR: BACKUP_ENCRYPTION_PASSPHRASE required for encrypted backup." >&2
    exit 1
  fi
  TEMP_DECRYPTED="$(mktemp /tmp/restora_restore_XXXXXX.dump)"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass env:BACKUP_ENCRYPTION_PASSPHRASE -in "${BACKUP_FILE}" -out "${TEMP_DECRYPTED}"
  RESTORE_SOURCE="${TEMP_DECRYPTED}"
fi

pg_restore --clean --if-exists --no-owner --no-privileges --dbname="${TARGET_DATABASE_URL}" "${RESTORE_SOURCE}"
echo "Restore completed successfully from ${BACKUP_FILE}"
