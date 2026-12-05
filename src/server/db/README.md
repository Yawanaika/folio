# SQLite / Drizzle Foundation

## Commands

```bash
# 1. Initialize or upgrade the SQLite database
pnpm db:migrate

# 2. Seed or update the admin account (password >= 12 chars)
ADMIN_USERNAME=admin \
ADMIN_PASSWORD='replace-with-a-strong-password' \
pnpm db:seed-admin

# 3. Online WAL-safe backup + integrity check
pnpm db:backup --prune

# 4. Verify and restore a backup (stop the app first)
pnpm db:restore ./backups/folio-<timestamp>.db --target ./data/folio.db

# 5. Reconcile denormalized counters (category/tag post_count)
pnpm db:reconcile
```

## Rules

- Never edit an already-applied migration under `src/server/db/migrations/`. `runMigrations` verifies SHA-256 digests and aborts on drift.
- Never copy a live WAL database with `cp`; always use `pnpm db:backup` (powered by `better-sqlite3`'s online `.backup()` API).
- Pass `DATABASE_PATH` explicitly when targeting a non-default database file from CLI scripts.
