import "server-only";
import type Database from "better-sqlite3";
import type { AppDatabase } from "@/server/db/client";

export type CacheDomain =
  | "settings"
  | "media"
  | "posts"
  | "postStats"
  | "taxonomy"
  | "memos"
  | "albums"
  | "projects"
  | "bookmarks"
  | "friends"
  | "externalLinks"
  | "now"
  | "music"
  | "games"
  | "anime"
  | "comments"
  | "stats"
  | "series"
  | "books"
  | "redirects"
  | "newsletter";

const ALL_DOMAINS: readonly CacheDomain[] = [
  "settings",
  "media",
  "posts",
  "postStats",
  "taxonomy",
  "memos",
  "albums",
  "projects",
  "bookmarks",
  "friends",
  "externalLinks",
  "now",
  "music",
  "games",
  "anime",
  "comments",
  "stats",
  "series",
  "books",
  "redirects",
  "newsletter",
];

const globalStore = globalThis as unknown as {
  __folioSingletons?: Map<string, unknown>;
  __folioDbToSqlite?: WeakMap<object, Database.Database>;
  __folioDbCaches?: WeakMap<object, DbRuntimeCache>;
};

/**
 * Returns a process-wide singleton stored on `globalThis` so Next.js production
 * server chunks share caches, rate limiters, and in-flight maps instead of
 * diverging across route bundles.
 */
export function getGlobalSingleton<T>(key: string, init: () => T): T {
  let map = globalStore.__folioSingletons;
  if (!map) {
    map = new Map<string, unknown>();
    globalStore.__folioSingletons = map;
  }
  if (map.has(key)) {
    return map.get(key) as T;
  }
  const created = init();
  map.set(key, created);
  return created;
}

function getDbToSqliteMap(): WeakMap<object, Database.Database> {
  if (!globalStore.__folioDbToSqlite) {
    globalStore.__folioDbToSqlite = new WeakMap();
  }
  return globalStore.__folioDbToSqlite;
}

function getDbCacheMap(): WeakMap<object, DbRuntimeCache> {
  if (!globalStore.__folioDbCaches) {
    globalStore.__folioDbCaches = new WeakMap();
  }
  return globalStore.__folioDbCaches;
}

export function registerDbConnection(
  db: AppDatabase,
  sqlite: Database.Database,
): void {
  getDbToSqliteMap().set(db, sqlite);
}

export function resolveSqliteFromDb(
  db: AppDatabase,
): Database.Database | null {
  const mapped = getDbToSqliteMap().get(db);
  if (mapped) return mapped;
  const client = (db as unknown as { $client?: Database.Database }).$client;
  if (client && typeof client.prepare === "function") {
    getDbToSqliteMap().set(db, client);
    return client;
  }
  return null;
}

interface CacheEntry<T> {
  value: T;
  domains: readonly CacheDomain[];
  epochs: readonly number[];
  expiresAt: number;
}

const DEFAULT_MAX_ENTRIES = 600;
const DATA_VERSION_POLL_MS = 500;

export class DbRuntimeCache {
  private readonly sqlite: Database.Database | null;
  private readonly totalChangesStmt: Database.Statement | null;
  private readonly dataVersionStmt: Database.Statement | null;
  private readonly epochs = new Map<CacheDomain, number>();
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly statements = new Map<string, Database.Statement>();
  private lastKnownChanges: number | null = null;
  private lastKnownDataVersion: number | null = null;
  private lastDataVersionCheckAt = 0;

  /**
   * Cached earliest `scheduled_at` epoch ms among `status = 'scheduled'` posts.
   * - `undefined`: not yet inspected
   * - `null`: no scheduled posts exist
   * - `number`: earliest scheduled timestamp in ms
   */
  public nextScheduledAt: number | null | undefined = undefined;
  /** True once verified that no `memo` rows have `tags_indexed = 0`. */
  public memoTagsSynced = false;
  /** True once verified that no `post` rows have `links_indexed = 0`. */
  public postLinksSynced = false;

  constructor(sqlite: Database.Database | null) {
    this.sqlite = sqlite;
    for (const domain of ALL_DOMAINS) {
      this.epochs.set(domain, 1);
    }

    if (sqlite && sqlite.open) {
      this.totalChangesStmt = sqlite.prepare("SELECT total_changes()").pluck();
      this.dataVersionStmt = sqlite.prepare("PRAGMA data_version").pluck();
      this.lastKnownChanges = this.readTotalChanges();
      this.lastKnownDataVersion = this.readDataVersion();
      this.lastDataVersionCheckAt = Date.now();
    } else {
      this.totalChangesStmt = null;
      this.dataVersionStmt = null;
    }
  }

  private readTotalChanges(): number | null {
    if (!this.totalChangesStmt || !this.sqlite?.open) return null;
    try {
      const val = this.totalChangesStmt.get();
      return typeof val === "number" ? val : null;
    } catch {
      return null;
    }
  }

  private readDataVersion(): number | null {
    if (!this.dataVersionStmt || !this.sqlite?.open) return null;
    try {
      const val = this.dataVersionStmt.get();
      return typeof val === "number" ? val : null;
    } catch {
      return null;
    }
  }

  /**
   * Detects out-of-band SQLite writes (e.g. direct Drizzle inserts in tests,
   * or external CLI scripts such as `db:reconcile` / `db:seed-admin` via
   * `PRAGMA data_version`) and clears stale state automatically.
   */
  public syncExternalWrites(now = Date.now()): void {
    const currentChanges = this.readTotalChanges();
    if (
      currentChanges !== null &&
      this.lastKnownChanges !== null &&
      currentChanges !== this.lastKnownChanges
    ) {
      this.lastKnownChanges = currentChanges;
      this.invalidateAllInternal();
      return;
    }

    if (now - this.lastDataVersionCheckAt >= DATA_VERSION_POLL_MS) {
      this.lastDataVersionCheckAt = now;
      const currentVersion = this.readDataVersion();
      if (
        currentVersion !== null &&
        this.lastKnownDataVersion !== null &&
        currentVersion !== this.lastKnownDataVersion
      ) {
        this.lastKnownDataVersion = currentVersion;
        this.invalidateAllInternal();
      }
    }
  }

  private invalidateAllInternal(): void {
    for (const domain of ALL_DOMAINS) {
      this.epochs.set(domain, (this.epochs.get(domain) ?? 1) + 1);
    }
    this.entries.clear();
    this.nextScheduledAt = undefined;
    this.memoTagsSynced = false;
    this.postLinksSynced = false;
  }

  public getEpoch(domain: CacheDomain): number {
    this.syncExternalWrites();
    return this.epochs.get(domain) ?? 1;
  }

  public getVersionTag(domains: readonly CacheDomain[]): string {
    this.syncExternalWrites();
    return domains.map((d) => `${d}:${this.epochs.get(d) ?? 1}`).join("|");
  }

  /**
   * Bumps specified domain epochs and synchronizes `lastKnownChanges` so normal
   * service mutations invalidate ONLY their affected domains without evicting
   * unrelated cached data (e.g., visitor stats never evict posts or settings).
   */
  public invalidate(domains: CacheDomain | readonly CacheDomain[]): void {
    const list = Array.isArray(domains) ? domains : [domains];
    for (const domain of list) {
      this.epochs.set(domain, (this.epochs.get(domain) ?? 1) + 1);
      if (domain === "posts") {
        this.nextScheduledAt = undefined;
      }
    }
    const changes = this.readTotalChanges();
    if (changes !== null) {
      this.lastKnownChanges = changes;
    }
  }

  /**
   * Marks the current SQLite `total_changes()` as expected after a write that
   * does not affect any cached public domain (e.g. `audit_log` or `post_draft`).
   */
  public acknowledgeWrite(): void {
    const changes = this.readTotalChanges();
    if (changes !== null) {
      this.lastKnownChanges = changes;
    }
  }

  public invalidateAll(): void {
    this.invalidateAllInternal();
    const changes = this.readTotalChanges();
    if (changes !== null) {
      this.lastKnownChanges = changes;
    }
  }

  public peek<T>(domains: readonly CacheDomain[], key: string): T | undefined {
    const now = Date.now();
    this.syncExternalWrites(now);
    const existing = this.entries.get(key);
    if (!existing) return undefined;
    if (existing.expiresAt !== 0 && existing.expiresAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    if (existing.domains.length !== domains.length) return undefined;
    for (let i = 0; i < existing.domains.length; i++) {
      if (
        existing.domains[i] !== domains[i] ||
        (this.epochs.get(existing.domains[i]!) ?? 1) !== existing.epochs[i]
      ) {
        this.entries.delete(key);
        return undefined;
      }
    }
    return existing.value as T;
  }

  public set<T>(
    domains: readonly CacheDomain[],
    key: string,
    value: T,
    options?: { ttlMs?: number; maxEntries?: number },
  ): void {
    const now = Date.now();
    const maxEntries = options?.maxEntries ?? DEFAULT_MAX_ENTRIES;
    while (this.entries.size >= maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    const capturedEpochs = domains.map((d) => this.epochs.get(d) ?? 1);
    const ttlMs = options?.ttlMs ?? 0;
    this.entries.set(key, {
      value,
      domains,
      epochs: capturedEpochs,
      expiresAt: ttlMs > 0 ? now + ttlMs : 0,
    });
  }

  public getOrCompute<T>(
    domains: readonly CacheDomain[],
    key: string,
    compute: () => T,
    options?: { ttlMs?: number; maxEntries?: number },
  ): T {
    const now = Date.now();
    this.syncExternalWrites(now);

    const existing = this.entries.get(key);
    if (existing) {
      let valid = existing.expiresAt === 0 || existing.expiresAt > now;
      if (valid) {
        for (let i = 0; i < existing.domains.length; i++) {
          if (
            (this.epochs.get(existing.domains[i]!) ?? 1) !== existing.epochs[i]
          ) {
            valid = false;
            break;
          }
        }
      }
      if (valid) {
        // Refresh LRU recency
        this.entries.delete(key);
        this.entries.set(key, existing);
        return existing.value as T;
      }
      this.entries.delete(key);
    }

    const value = compute();
    const maxEntries = options?.maxEntries ?? DEFAULT_MAX_ENTRIES;
    while (this.entries.size >= maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }

    const capturedEpochs = domains.map((d) => this.epochs.get(d) ?? 1);
    const ttlMs = options?.ttlMs ?? 0;
    this.entries.set(key, {
      value,
      domains,
      epochs: capturedEpochs,
      expiresAt: ttlMs > 0 ? now + ttlMs : 0,
    });
    return value;
  }

  public async getOrComputeAsync<T>(
    domains: readonly CacheDomain[],
    key: string,
    compute: () => Promise<T>,
    options?: { ttlMs?: number; maxEntries?: number },
  ): Promise<T> {
    const now = Date.now();
    this.syncExternalWrites(now);

    const existing = this.entries.get(key);
    if (existing) {
      let valid = existing.expiresAt === 0 || existing.expiresAt > now;
      if (valid) {
        for (let i = 0; i < existing.domains.length; i++) {
          if (
            (this.epochs.get(existing.domains[i]!) ?? 1) !== existing.epochs[i]
          ) {
            valid = false;
            break;
          }
        }
      }
      if (valid) {
        this.entries.delete(key);
        this.entries.set(key, existing);
        return existing.value as T;
      }
      this.entries.delete(key);
    }

    const preEpochs = domains.map((d) => this.epochs.get(d) ?? 1);
    const value = await compute();

    // Only store if no invalidation occurred while the async computation ran.
    let unchanged = true;
    for (let i = 0; i < domains.length; i++) {
      if ((this.epochs.get(domains[i]!) ?? 1) !== preEpochs[i]) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) {
      const maxEntries = options?.maxEntries ?? DEFAULT_MAX_ENTRIES;
      while (this.entries.size >= maxEntries) {
        const oldest = this.entries.keys().next().value;
        if (oldest === undefined) break;
        this.entries.delete(oldest);
      }
      const ttlMs = options?.ttlMs ?? 0;
      this.entries.set(key, {
        value,
        domains,
        epochs: preEpochs,
        expiresAt: ttlMs > 0 ? Date.now() + ttlMs : 0,
      });
    }
    return value;
  }

  /**
   * Returns a cached compiled better-sqlite3 Statement for hot raw SQL queries.
   */
  public prepareCached(sqlText: string): Database.Statement | null {
    if (!this.sqlite || !this.sqlite.open) return null;
    let stmt = this.statements.get(sqlText);
    if (!stmt) {
      if (this.statements.size >= 128) {
        const oldest = this.statements.keys().next().value;
        if (oldest !== undefined) this.statements.delete(oldest);
      }
      stmt = this.sqlite.prepare(sqlText);
      this.statements.set(sqlText, stmt);
    }
    return stmt;
  }
}

export function getDbCacheForSqlite(sqlite: Database.Database): DbRuntimeCache {
  const map = getDbCacheMap();
  let cache = map.get(sqlite);
  if (!cache) {
    cache = new DbRuntimeCache(sqlite);
    map.set(sqlite, cache);
  }
  return cache;
}

export function getDbCache(db: AppDatabase): DbRuntimeCache {
  const sqlite = resolveSqliteFromDb(db);
  if (sqlite) {
    return getDbCacheForSqlite(sqlite);
  }
  const map = getDbCacheMap();
  let cache = map.get(db);
  if (!cache) {
    cache = new DbRuntimeCache(null);
    map.set(db, cache);
  }
  return cache;
}

export function invalidateDbCache(
  db: AppDatabase,
  domains: CacheDomain | readonly CacheDomain[],
): void {
  getDbCache(db).invalidate(domains);
}

export function acknowledgeDbWrite(db: AppDatabase): void {
  getDbCache(db).acknowledgeWrite();
}

export function invalidateActiveGlobalCache(
  domains: CacheDomain | readonly CacheDomain[],
): void {
  const globalForDb = globalThis as unknown as {
    __folioSqlite?: Database.Database;
  };
  const sqlite = globalForDb.__folioSqlite;
  if (sqlite && sqlite.open) {
    getDbCacheForSqlite(sqlite).invalidate(domains);
  }
}
