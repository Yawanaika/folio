import crypto from "node:crypto";
import sharp from "sharp";
import { getGlobalSingleton } from "@/server/cache/runtime-cache";
import { AppError } from "@/server/http/errors";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getSettingsService } from "@/server/modules/settings";

export const dynamic = "force-dynamic";

interface OgCacheEntry {
  png: Buffer;
  etag: string;
}

interface OgCacheState {
  entries: Map<string, OgCacheEntry>;
  totalBytes: number;
}

const OG_CACHE_MAX_ENTRIES = 100;
const OG_CACHE_MAX_BYTES = 8 * 1024 * 1024;

function getOgCache(): OgCacheState {
  return getGlobalSingleton<OgCacheState>("og.imageCache", () => ({
    entries: new Map<string, OgCacheEntry>(),
    totalBytes: 0,
  }));
}

function getCachedOg(key: string): OgCacheEntry | null {
  const state = getOgCache();
  const entry = state.entries.get(key);
  if (!entry) return null;
  state.entries.delete(key);
  state.entries.set(key, entry);
  return entry;
}

function setCachedOg(key: string, entry: OgCacheEntry): void {
  const state = getOgCache();
  const prev = state.entries.get(key);
  if (prev) {
    state.totalBytes -= prev.png.length;
    state.entries.delete(key);
  }
  while (
    state.entries.size >= OG_CACHE_MAX_ENTRIES ||
    state.totalBytes + entry.png.length > OG_CACHE_MAX_BYTES
  ) {
    const oldestKey = state.entries.keys().next().value;
    if (!oldestKey) break;
    const oldest = state.entries.get(oldestKey);
    if (oldest) state.totalBytes -= oldest.png.length;
    state.entries.delete(oldestKey);
  }
  if (entry.png.length <= OG_CACHE_MAX_BYTES) {
    state.entries.set(key, entry);
    state.totalBytes += entry.png.length;
  }
}

function escapeSvg(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean) return [];
  const chars = [...clean];
  const lines: string[] = [];
  let cursor = 0;
  while (cursor < chars.length && lines.length < maxLines) {
    let slice = chars.slice(cursor, cursor + maxCharsPerLine).join("");
    cursor += maxCharsPerLine;
    if (lines.length === maxLines - 1 && cursor < chars.length) {
      slice = `${slice.slice(0, Math.max(1, slice.length - 1))}…`;
    }
    lines.push(slice);
  }
  return lines;
}

export async function GET(request: Request) {
  try {
    enforceRateLimit(request, rateLimits.ogImage);
  } catch (err) {
    if (err instanceof AppError && err.status === 429) {
      return new Response("Too Many Requests", {
        status: 429,
        headers: { "Retry-After": "60", "Cache-Control": "no-store" },
      });
    }
    throw err;
  }

  const url = new URL(request.url);
  let siteTitle = "Folio";
  let siteAuthor = "";
  let defaultSubtitle = "个人博客与数字花园";
  try {
    const settings = getSettingsService().getPublic();
    siteTitle = settings.title || siteTitle;
    siteAuthor = settings.author || "";
    defaultSubtitle = settings.subtitle || defaultSubtitle;
  } catch {
    // Fallback gracefully during early startup
  }

  const rawTitle = (url.searchParams.get("title") || siteTitle).slice(0, 120);
  const rawSubtitle = (
    url.searchParams.get("subtitle") || defaultSubtitle
  ).slice(0, 140);
  const rawKicker = (url.searchParams.get("kicker") || "FOLIO").slice(0, 40);
  const footerText = siteAuthor ? `${siteTitle} · ${siteAuthor}` : siteTitle;

  const cacheKey = `${rawTitle}\0${rawSubtitle}\0${rawKicker}\0${footerText}`;
  let cached = getCachedOg(cacheKey);
  if (!cached) {
    const titleLines = wrapLines(rawTitle, 20, 3);
    const subtitleLines = wrapLines(rawSubtitle, 38, 2);

    const titleSvg = titleLines
      .map(
        (line, idx) =>
          `<text x="92" y="${265 + idx * 68}" font-size="52" font-weight="700" fill="#1f1d1a" font-family="serif">${escapeSvg(line)}</text>`,
      )
      .join("");

    const subBaseY = 265 + titleLines.length * 68 + 26;
    const subtitleSvg = subtitleLines
      .map(
        (line, idx) =>
          `<text x="92" y="${subBaseY + idx * 34}" font-size="24" fill="#5c564e" font-family="sans-serif">${escapeSvg(line)}</text>`,
      )
      .join("");

    const svg = `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="#faf8f5"/>
  <rect x="36" y="36" width="1128" height="558" fill="none" stroke="#e4ddd2" stroke-width="2"/>
  <rect x="44" y="44" width="1112" height="542" fill="none" stroke="#efe9df" stroke-width="1"/>
  <rect x="92" y="102" width="44" height="4" fill="#9c3c2b"/>
  <text x="150" y="110" font-size="18" letter-spacing="4" fill="#9c3c2b" font-family="sans-serif">${escapeSvg(rawKicker.toUpperCase())}</text>
  ${titleSvg}
  ${subtitleSvg}
  <line x1="92" y1="518" x2="1108" y2="518" stroke="#e4ddd2" stroke-width="1.5"/>
  <text x="92" y="556" font-size="22" fill="#5c564e" font-family="serif">${escapeSvg(footerText)}</text>
  <rect x="1044" y="530" width="64" height="36" rx="4" fill="#9c3c2b"/>
  <text x="1076" y="555" text-anchor="middle" font-size="16" font-weight="700" fill="#faf8f5" font-family="serif">印</text>
</svg>`;

    const png = await sharp(Buffer.from(svg, "utf8"))
      .png({ compressionLevel: 6 })
      .toBuffer();
    const etag = `W/"og-${crypto.createHash("sha1").update(cacheKey).digest("hex").slice(0, 16)}"`;
    cached = { png, etag };
    setCachedOg(cacheKey, cached);
  }

  if (request.headers.get("if-none-match") === cached.etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag: cached.etag,
        "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  }

  return new Response(new Uint8Array(cached.png), {
    status: 200,
    headers: {
      "content-type": "image/png",
      "content-length": String(cached.png.length),
      etag: cached.etag,
      "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  });
}
