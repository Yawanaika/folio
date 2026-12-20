import "server-only";

interface CacheEntry<T> {
  value: T;
  revision: number;
}

const MAX_ENTRIES = 200;
const store = new Map<string, CacheEntry<unknown>>();
let cacheRevision = 1;

export function getMarkdownCacheRevision(): number {
  return cacheRevision;
}

export function bumpMarkdownCacheRevision(): void {
  cacheRevision += 1;
  store.clear();
}

export function getCachedMarkdown<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry || entry.revision !== cacheRevision) {
    if (entry) store.delete(key);
    return null;
  }
  // Refresh LRU recency
  store.delete(key);
  store.set(key, entry);
  return entry.value as T;
}

export function setCachedMarkdown<T>(key: string, value: T): void {
  if (store.has(key)) {
    store.delete(key);
  }
  while (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
  store.set(key, { value, revision: cacheRevision });
}
