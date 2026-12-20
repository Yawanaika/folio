import "server-only";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import {
  buildBlurredMediaPreviewUrl,
  buildProtectedMediaOriginalUrl,
} from "@/lib/media-blur";
import type { AppDatabase } from "@/server/db/client";
import { media } from "@/server/db/schema";
import { bumpMarkdownCacheRevision } from "@/server/markdown/cache";
import {
  readPublicMediaRewriteConfig,
  rewriteToPublicMediaUrl,
  type PublicMediaRewriteConfig,
} from "@/server/modules/imagebed/public-url";

export interface ResolvedBlurredMedia {
  id: number;
  remotePath: string;
  blurUrl: string;
  fullUrl: string;
}

export interface SiteMediaRewriter {
  rewrite: (url: string) => string;
  resolveBlurred: (url: string) => ResolvedBlurredMedia | null;
  hasBlurred: boolean;
}

function decodePathSafely(rawPath: string): string {
  return rawPath
    .split("/")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join("/")
    .replace(/^\/+/, "");
}

/**
 * Extracts the normalized imagebed `remotePath` from either an upstream
 * CloudFlare-ImgBed `/file/<key>` URL, a configured `publicBaseUrl/<key>`,
 * or a same-origin `/m/<key>` proxy URL.
 */
export function extractImagebedRemotePath(
  rawUrl: string,
  cfg: PublicMediaRewriteConfig,
): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const tryExtractWithPrefix = (
    candidate: string,
    prefix: string,
  ): string | null => {
    const cleanPrefix = prefix.trim().replace(/\/+$/, "");
    if (!cleanPrefix) return null;

    if (cleanPrefix.startsWith("/")) {
      let parsed: URL;
      try {
        parsed = new URL(candidate, "https://folio.local");
      } catch {
        return null;
      }
      // Only match relative URLs or URLs on the same path prefix when prefix is relative
      if (!candidate.startsWith("/")) {
        // Also allow matching absolute site URLs carrying the configured proxy prefix (e.g. https://blog.example.com/m/...)
        if (!parsed.pathname.startsWith(`${cleanPrefix}/`)) return null;
      }
      if (!parsed.pathname.startsWith(`${cleanPrefix}/`)) return null;
      const key = decodePathSafely(
        parsed.pathname.slice(cleanPrefix.length + 1),
      );
      return key || null;
    }

    let prefixUrl: URL;
    let parsed: URL;
    try {
      prefixUrl = new URL(cleanPrefix);
      parsed = new URL(candidate);
    } catch {
      return null;
    }
    if (parsed.origin.toLowerCase() !== prefixUrl.origin.toLowerCase()) {
      return null;
    }
    const basePath = prefixUrl.pathname.replace(/\/+$/, "");
    const fullPrefix = `${basePath}/`;
    if (!parsed.pathname.startsWith(fullPrefix)) return null;
    const key = decodePathSafely(parsed.pathname.slice(fullPrefix.length));
    return key || null;
  };

  // 1. Check configured publicBaseUrl (e.g. "/m" or "https://blog.example.com/m")
  if (cfg.publicBaseUrl) {
    const matched = tryExtractWithPrefix(trimmed, cfg.publicBaseUrl);
    if (matched) return matched;
  }

  // 2. Check upstream CloudFlare-ImgBed baseUrl + "/file/"
  if (cfg.baseUrl) {
    let sourceBase: URL;
    let parsed: URL;
    try {
      sourceBase = new URL(cfg.baseUrl);
      parsed = new URL(trimmed);
      if (parsed.origin.toLowerCase() === sourceBase.origin.toLowerCase()) {
        const basePath = sourceBase.pathname.replace(/\/+$/, "");
        const filePrefix = `${basePath}/file/`;
        if (parsed.pathname.startsWith(filePrefix)) {
          const key = decodePathSafely(parsed.pathname.slice(filePrefix.length));
          if (key) return key;
        }
      }
    } catch {
      // Ignore unparseable URL
    }
  }

  // 3. Fallback: recognize default relative `/m/<key>` proxy path even if publicBaseUrl isn't explicitly saved
  if (cfg.publicBaseUrl !== "/m") {
    const matchedDefault = tryExtractWithPrefix(trimmed, "/m");
    if (matchedDefault) return matchedDefault;
  }

  return null;
}

/**
 * Creates a public-facing media URL rewriter that both:
 * 1) Rewrites upstream imagebed URLs to the configured `publicBaseUrl`, and
 * 2) Replaces any URL pointing to a blur-protected `media` record with the
 *    server-gated preview endpoint `/api/media/file/<id>?variant=blur`, so
 *    unauthenticated visitors never see the raw URL in HTML/JSON/RSS.
 */
export function createSiteMediaRewriter(db: AppDatabase): SiteMediaRewriter {
  const cfg = readPublicMediaRewriteConfig(db);
  const blurredByPath = new Map<string, number>();

  try {
    const rows = db
      .select({ id: media.id, remotePath: media.remotePath })
      .from(media)
      .where(eq(media.isBlurred, true))
      .all();
    for (const row of rows) {
      const normalized = row.remotePath.trim().replace(/^\/+/, "");
      if (normalized) {
        blurredByPath.set(normalized, row.id);
      }
    }
  } catch {
    // During build/uninitialized DB gracefully degrade to standard public rewriter
  }

  const resolveBlurred = (rawUrl: string): ResolvedBlurredMedia | null => {
    if (blurredByPath.size === 0 || !rawUrl) return null;
    const remotePath = extractImagebedRemotePath(rawUrl, cfg);
    if (!remotePath) return null;
    const id = blurredByPath.get(remotePath);
    if (!id) return null;
    return {
      id,
      remotePath,
      blurUrl: buildBlurredMediaPreviewUrl(id),
      fullUrl: buildProtectedMediaOriginalUrl(id),
    };
  };

  const rewrite = (rawUrl: string): string => {
    const blurred = resolveBlurred(rawUrl);
    if (blurred) return blurred.blurUrl;
    if (!cfg.baseUrl || !cfg.publicBaseUrl) return rawUrl;
    return rewriteToPublicMediaUrl(rawUrl, cfg.baseUrl, cfg.publicBaseUrl);
  };

  return {
    rewrite,
    resolveBlurred,
    hasBlurred: blurredByPath.size > 0,
  };
}

/**
 * Checks whether a specific imagebed `remotePath` is currently marked as
 * blur-protected in SQLite. Used for defense-in-depth inside `/m/[...path]`.
 */
export function isRemotePathBlurred(
  db: AppDatabase,
  remotePath: string,
): boolean {
  const normalized = remotePath.trim().replace(/^\/+/, "");
  if (!normalized) return false;
  try {
    const row = db
      .select({ isBlurred: media.isBlurred })
      .from(media)
      .where(eq(media.remotePath, normalized))
      .get();
    return Boolean(row?.isBlurred);
  } catch {
    return false;
  }
}

/**
 * Rewrites any raw URLs in Markdown/text that reference a blur-protected media
 * record to the server-gated preview URL `/api/media/file/<id>?variant=blur`,
 * preventing raw imagebed/proxy URLs from leaking through public JSON APIs.
 */
export function redactBlurredUrlsInText(
  text: string,
  db: AppDatabase,
): string {
  if (!text) return text;
  const rewriter = createSiteMediaRewriter(db);
  if (!rewriter.hasBlurred) return text;

  return text.replace(
    /(https?:\/\/[^\s"'<>()[\]]+|\/m\/[^\s"'<>()[\]]+)/g,
    (candidate) => {
      const blurred = rewriter.resolveBlurred(candidate);
      return blurred ? blurred.blurUrl : candidate;
    },
  );
}

/**
 * Generates a genuinely low-resolution, heavily blurred WebP preview via sharp
 * so unauthenticated clients never receive clear image bytes.
 */
export async function generateBlurredPreview(
  rawBuffer: Buffer,
): Promise<Buffer> {
  return sharp(rawBuffer, { pages: 1, limitInputPixels: 25_000_000 })
    .rotate()
    .resize({
      width: 320,
      height: 320,
      fit: "inside",
      withoutEnlargement: true,
    })
    .blur(18)
    .webp({ quality: 55 })
    .toBuffer();
}

interface BlurCacheEntry {
  buffer: Buffer;
  expiresAt: number;
}

const BLUR_CACHE_TTL_MS = 30 * 60_000;
const BLUR_CACHE_MAX_ENTRIES = 120;
const BLUR_CACHE_MAX_BYTES = 6 * 1024 * 1024;

const blurPreviewCache = new Map<string, BlurCacheEntry>();
let blurCacheTotalBytes = 0;

function evictExpiredBlurCache(now: number): void {
  for (const [key, entry] of blurPreviewCache) {
    if (entry.expiresAt <= now) {
      blurCacheTotalBytes -= entry.buffer.length;
      blurPreviewCache.delete(key);
    }
  }
}

export function getCachedBlurredPreview(key: string): Buffer | null {
  const now = Date.now();
  const entry = blurPreviewCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    blurCacheTotalBytes -= entry.buffer.length;
    blurPreviewCache.delete(key);
    return null;
  }
  // Refresh LRU recency
  blurPreviewCache.delete(key);
  blurPreviewCache.set(key, entry);
  return entry.buffer;
}

export function setCachedBlurredPreview(key: string, buffer: Buffer): void {
  const now = Date.now();
  evictExpiredBlurCache(now);

  const existing = blurPreviewCache.get(key);
  if (existing) {
    blurCacheTotalBytes -= existing.buffer.length;
    blurPreviewCache.delete(key);
  }

  while (
    blurPreviewCache.size >= BLUR_CACHE_MAX_ENTRIES ||
    blurCacheTotalBytes + buffer.length > BLUR_CACHE_MAX_BYTES
  ) {
    const oldestKey = blurPreviewCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = blurPreviewCache.get(oldestKey);
    if (oldest) blurCacheTotalBytes -= oldest.buffer.length;
    blurPreviewCache.delete(oldestKey);
  }

  if (buffer.length <= BLUR_CACHE_MAX_BYTES) {
    blurPreviewCache.set(key, {
      buffer,
      expiresAt: now + BLUR_CACHE_TTL_MS,
    });
    blurCacheTotalBytes += buffer.length;
  }
}

export function invalidateBlurredPreviewCache(mediaId?: number): void {
  bumpMarkdownCacheRevision();
  if (mediaId === undefined) {
    blurPreviewCache.clear();
    blurCacheTotalBytes = 0;
    return;
  }
  const prefix = `${mediaId}:`;
  for (const [key, entry] of blurPreviewCache) {
    if (key.startsWith(prefix)) {
      blurCacheTotalBytes -= entry.buffer.length;
      blurPreviewCache.delete(key);
    }
  }
}
