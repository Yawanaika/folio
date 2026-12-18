#!/usr/bin/env bash
set -euo pipefail

# Daily SQLite maintenance: online WAL-safe backup with retention + counter/FTS reconcile.
# Designed for cron / systemd timer on the production host or inside the folio container.

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

DATABASE_PATH="${DATABASE_PATH:-./data/folio.db}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"

if command -v flock >/dev/null 2>&1; then
  LOCK_FILE="$(dirname "$DATABASE_PATH")/.folio-maintenance.lock"
  mkdir -p "$(dirname "$LOCK_FILE")"
  exec 9>"$LOCK_FILE"
  flock -n 9 || { echo "[folio-maintenance] another maintenance run is active, skipping."; exit 0; }
fi

echo "[folio-maintenance] starting backup..."
DATABASE_PATH="$DATABASE_PATH" BACKUP_DIR="$BACKUP_DIR" pnpm db:backup --prune

echo "[folio-maintenance] reconciling counters and FTS5 index..."
DATABASE_PATH="$DATABASE_PATH" pnpm db:reconcile

echo "[folio-maintenance] completed successfully."
