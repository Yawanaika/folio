#!/usr/bin/env bash
set -euo pipefail

# Daily SQLite maintenance: online WAL-safe backup (+ optional Cloudflare R2 offsite sync)
# with retention + counter/FTS reconcile + optional failure alerting.

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

DATABASE_PATH="${DATABASE_PATH:-./data/folio.db}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"

notify_failure() {
  local exit_code=$?
  local failed_cmd="${BASH_COMMAND:-unknown}"
  echo "[folio-maintenance] FAILED (exit=${exit_code}) at: ${failed_cmd}" >&2
  if [[ -z "${TELEGRAM_ALERT_BOT_TOKEN:-}" && -z "${ALERT_WEBHOOK_URL:-}" ]]; then
    return 0
  fi
  # Prefer shared TypeScript alert helper (safe JSON + ALERT_WEBHOOK_SECRET HMAC)
  if FOLIO_FAILED_EXIT="$exit_code" FOLIO_FAILED_CMD="$failed_cmd" \
    pnpm exec tsx -e '
      import { sendOpsAlert } from "./src/server/storage/alert";
      const exitCode = Number(process.env.FOLIO_FAILED_EXIT || 1);
      const failedCmd = process.env.FOLIO_FAILED_CMD || "unknown";
      sendOpsAlert({
        level: "error",
        title: "Folio 日常维护失败",
        message: `exit=${exitCode} · ${failedCmd}`,
        details: { exitCode, failedCmd },
      }).then((res) => {
        if (res.sent === 0 && res.failed > 0) process.exit(1);
      }).catch(() => {
        process.exit(1);
      });
    ' >/dev/null 2>&1; then
    return 0
  fi
  if command -v curl >/dev/null 2>&1; then
    if [[ -n "${TELEGRAM_ALERT_BOT_TOKEN:-}" && -n "${TELEGRAM_ALERT_CHAT_ID:-}" ]]; then
      curl -fsS --max-time 8 -X POST \
        "https://api.telegram.org/bot${TELEGRAM_ALERT_BOT_TOKEN}/sendMessage" \
        -d "chat_id=${TELEGRAM_ALERT_CHAT_ID}" \
        --data-urlencode "text=[ERROR] Folio 日常维护失败 (exit=${exit_code}): ${failed_cmd}" \
        >/dev/null 2>&1 || true
    fi
    if [[ -n "${ALERT_WEBHOOK_URL:-}" ]]; then
      curl -fsS --max-time 8 -X POST "${ALERT_WEBHOOK_URL}" \
        -H "content-type: application/json" \
        -d "{\"source\":\"folio-maintenance\",\"level\":\"error\",\"title\":\"Folio 日常维护失败\",\"exitCode\":${exit_code}}" \
        >/dev/null 2>&1 || true
    fi
  fi
}
trap notify_failure ERR

if command -v flock >/dev/null 2>&1; then
  LOCK_FILE="$(dirname "$DATABASE_PATH")/.folio-maintenance.lock"
  mkdir -p "$(dirname "$LOCK_FILE")"
  exec 9>"$LOCK_FILE"
  flock -n 9 || { echo "[folio-maintenance] another maintenance run is active, skipping."; exit 0; }
fi

# `pnpm db:backup` automatically resolves R2 sync from Admin UI (`private.backup.r2`,
# decrypted via AUTH_SECRET) or env (`R2_BACKUP_ENABLED=1` + R2_* variables), while
# respecting explicit disable switches (`enabled: false` / `R2_BACKUP_ENABLED=0`).
BACKUP_ARGS=("--prune")

echo "[folio-maintenance] starting backup (${BACKUP_ARGS[*]})..."
DATABASE_PATH="$DATABASE_PATH" BACKUP_DIR="$BACKUP_DIR" pnpm db:backup "${BACKUP_ARGS[@]}"

IS_READ_ONLY=0
case "${SITE_READ_ONLY:-0}" in
  1|true|TRUE|True) IS_READ_ONLY=1 ;;
esac

if [[ "$IS_READ_ONLY" -eq 0 ]]; then
  echo "[folio-maintenance] reconciling counters and FTS5 index..."
  DATABASE_PATH="$DATABASE_PATH" pnpm db:reconcile
else
  echo "[folio-maintenance] SITE_READ_ONLY=${SITE_READ_ONLY}, skipping write-mode reconcile."
fi

if [[ "${SKIP_FRIEND_FEED_SYNC:-0}" != "1" && "$IS_READ_ONLY" -eq 0 ]]; then
  echo "[folio-maintenance] syncing friend blogroll RSS feeds..."
  DATABASE_PATH="$DATABASE_PATH" pnpm friends:sync-feeds \
    || echo "[folio-maintenance] warning: friend feed sync encountered an error (non-fatal)." >&2
fi

echo "[folio-maintenance] completed successfully."
