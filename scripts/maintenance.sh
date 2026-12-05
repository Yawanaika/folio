#!/usr/bin/env bash
set -euo pipefail

# Daily SQLite maintenance: online WAL-safe backup with retention + counter/FTS reconcile.
# Designed for cron / systemd timer on the production host or inside the folio container.

DATABASE_PATH="${DATABASE_PATH:-./data/folio.db}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"

echo "[folio-maintenance] starting backup..."
DATABASE_PATH="$DATABASE_PATH" BACKUP_DIR="$BACKUP_DIR" pnpm db:backup --prune

echo "[folio-maintenance] reconciling counters and FTS5 index..."
DATABASE_PATH="$DATABASE_PATH" pnpm db:reconcile

echo "[folio-maintenance] completed successfully."
