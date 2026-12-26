import { getGlobalSingleton } from "@/server/cache/runtime-cache";
import { errors } from "./errors";
import { getClientIp } from "./ip";

export interface RateLimitRule {
  name: string;
  limit: number;
  windowMs: number;
}

interface Bucket {
  timestamps: number[];
  expiresAt: number;
}

const MAX_BUCKETS = 10_000;
const SWEEP_MIN_INTERVAL_MS = 1_000;

export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private lastSweepAt = 0;

  check(
    key: string,
    limit: number,
    windowMs: number,
    now = Date.now(),
  ): { allowed: boolean; remaining: number; retryAfterMs: number } {
    const cutoff = now - windowMs;
    const existing = this.buckets.get(key);
    const recent = existing
      ? existing.timestamps.filter((ts) => ts > cutoff)
      : [];

    if (recent.length >= limit) {
      const oldest = recent[0] ?? now;
      const retryAfterMs = Math.max(1, oldest + windowMs - now);
      const latest = recent[recent.length - 1] ?? now;
      // Refresh insertion order so active blocked buckets aren't FIFO-evicted first.
      this.buckets.delete(key);
      this.buckets.set(key, {
        timestamps: recent,
        expiresAt: latest + windowMs,
      });
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    recent.push(now);
    this.buckets.delete(key);
    this.buckets.set(key, {
      timestamps: recent,
      expiresAt: now + windowMs,
    });

    if (this.buckets.size > MAX_BUCKETS) {
      if (now - this.lastSweepAt >= SWEEP_MIN_INTERVAL_MS) {
        this.sweep(now);
        this.lastSweepAt = now;
      }
      // Enforce a strict O(1) hard cap via Map insertion order if still over limit.
      while (this.buckets.size > MAX_BUCKETS) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey === undefined) break;
        this.buckets.delete(oldestKey);
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - recent.length),
      retryAfterMs: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
    this.lastSweepAt = 0;
  }

  private sweep(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.expiresAt <= now) {
        this.buckets.delete(key);
      }
    }
  }
}

function getDefaultLimiter(): SlidingWindowLimiter {
  return getGlobalSingleton(
    "http.rateLimiter",
    () => new SlidingWindowLimiter(),
  );
}

export const rateLimits = {
  login: { name: "login", limit: 10, windowMs: 15 * 60_000 },
  view: { name: "view", limit: 60, windowMs: 60_000 },
  like: { name: "like", limit: 30, windowMs: 60_000 },
  search: { name: "search", limit: 60, windowMs: 60_000 },
  upload: { name: "upload", limit: 30, windowMs: 60_000 },
  comment: { name: "comment", limit: 10, windowMs: 5 * 60_000 },
  steamSync: { name: "steam-sync", limit: 12, windowMs: 60_000 },
  bangumiSync: { name: "bangumi-sync", limit: 6, windowMs: 60_000 },
  mediaSync: { name: "media-sync", limit: 10, windowMs: 60_000 },
  mediaFile: { name: "media-file", limit: 120, windowMs: 60_000 },
  ogImage: { name: "og-image", limit: 60, windowMs: 60_000 },
  bookmarkMetadata: { name: "bookmark-metadata", limit: 30, windowMs: 60_000 },
  adminTest: { name: "admin-test", limit: 15, windowMs: 60_000 },
  adminWrite: { name: "admin-write", limit: 120, windowMs: 60_000 },
  markdownPreview: { name: "markdown-preview", limit: 60, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitRule>;

export function enforceRateLimit(
  request: Request,
  rule: RateLimitRule,
  limiter: SlidingWindowLimiter = getDefaultLimiter(),
): void {
  const key = `${rule.name}:${getClientIp(request)}`;
  const result = limiter.check(key, rule.limit, rule.windowMs);
  if (!result.allowed) {
    throw errors.rateLimited("请求过于频繁，请稍后重试", result.retryAfterMs);
  }
}
