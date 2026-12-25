import "server-only";
import { getGlobalSingleton } from "@/server/cache/runtime-cache";

interface CacheEntry<T> {
  value: T;
  revision: number;
}

interface MarkdownCacheState {
  store: Map<string, CacheEntry<unknown>>;
  revision: number;
}

const MAX_ENTRIES = 400;

function getState(): MarkdownCacheState {
  return getGlobalSingleton<MarkdownCacheState>("markdown.cache", () => ({
    store: new Map<string, CacheEntry<unknown>>(),
    revision: 1,
  }));
}

export function getMarkdownCacheRevision(): number {
  return getState().revision;
}

export function bumpMarkdownCacheRevision(): void {
  const state = getState();
  state.revision += 1;
  state.store.clear();
}

export function getCachedMarkdown<T>(key: string): T | null {
  const state = getState();
  const entry = state.store.get(key);
  if (!entry || entry.revision !== state.revision) {
    if (entry) state.store.delete(key);
    return null;
  }
  // Refresh LRU recency
  state.store.delete(key);
  state.store.set(key, entry);
  return entry.value as T;
}

export function setCachedMarkdown<T>(key: string, value: T): void {
  const state = getState();
  if (state.store.has(key)) {
    state.store.delete(key);
  }
  while (state.store.size >= MAX_ENTRIES) {
    const oldest = state.store.keys().next().value;
    if (oldest === undefined) break;
    state.store.delete(oldest);
  }
  state.store.set(key, { value, revision: state.revision });
}
