import { errors } from "./errors";
import { getClientIp } from "./ip";

export interface RateLimitRule {
  name: string;
  limit: number;
  windowMs: number;
}

interface Bucket {
  timestamps: number[];
}

const MAX_BUCKETS = 10_000;

export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, Bucket>();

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
      this.buckets.set(key, { timestamps: recent });
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    recent.push(now);
    this.buckets.set(key, { timestamps: recent });

    if (this.buckets.size > MAX_BUCKETS) {
      this.sweep(now, windowMs);
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - recent.length),
      retryAfterMs: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
  }

  private sweep(now: number, maxWindowMs: number): void {
    const cutoff = now - maxWindowMs;
    for (const [key, bucket] of this.buckets) {
      const latest = bucket.timestamps[bucket.timestamps.length - 1] ?? 0;
      if (latest <= cutoff) {
        this.buckets.delete(key);
      }
    }
  }
}

const defaultLimiter = new SlidingWindowLimiter();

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
  bookmarkMetadata: { name: "bookmark-metadata", limit: 30, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitRule>;

export function enforceRateLimit(
  request: Request,
  rule: RateLimitRule,
  limiter: SlidingWindowLimiter = defaultLimiter,
): void {
  const key = `${rule.name}:${getClientIp(request)}`;
  const result = limiter.check(key, rule.limit, rule.windowMs);
  if (!result.allowed) {
    throw errors.rateLimited("请求过于频繁，请稍后重试", result.retryAfterMs);
  }
}
