#!/bin/sh
set -eu

if [ "${RUN_MIGRATIONS:-1}" != "0" ] && [ "${SITE_READ_ONLY:-0}" != "1" ]; then
  echo "[folio] running SQLite migrations..."
  pnpm db:migrate
elif [ "${SITE_READ_ONLY:-0}" = "1" ]; then
  echo "[folio] SITE_READ_ONLY=1, skipping SQLite migrations."
fi

exec ./node_modules/.bin/next start
