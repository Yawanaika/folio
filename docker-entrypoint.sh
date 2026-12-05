#!/bin/sh
set -eu

if [ "${RUN_MIGRATIONS:-1}" != "0" ]; then
  echo "[folio] running SQLite migrations..."
  pnpm db:migrate
fi

exec pnpm start
