#!/bin/sh
set -eu

is_read_only=0
case "${SITE_READ_ONLY:-0}" in
  1|true|TRUE|True) is_read_only=1 ;;
esac

if [ "${RUN_MIGRATIONS:-1}" != "0" ] && [ "$is_read_only" -eq 0 ]; then
  echo "[folio] running SQLite migrations..."
  pnpm db:migrate
elif [ "$is_read_only" -eq 1 ]; then
  echo "[folio] SITE_READ_ONLY=${SITE_READ_ONLY}, skipping SQLite migrations."
fi

exec ./node_modules/.bin/next start
