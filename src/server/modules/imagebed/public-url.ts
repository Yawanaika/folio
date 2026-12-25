import "server-only";
import { eq } from "drizzle-orm";
import { getDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import { imagebedSetting } from "@/server/db/schema";
import { env } from "@/server/env";
import { normalizeImagebedBaseUrl, normalizePublicBaseUrl } from "./contracts";

export interface PublicMediaRewriteConfig {
  baseUrl: string;
  publicBaseUrl: string;
}

/**
 * Rewrites an internal CloudFlare-ImgBed URL (`https://img.example.com/file/<key>`)
 * to the configured same-origin public prefix (e.g. `/m/<key>`).
 * Preserves query params and hash fragments (such as `#video`).
 */
export function rewriteToPublicMediaUrl(
  rawUrl: string,
  baseUrl: string,
  publicBaseUrl: string,
): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || !baseUrl || !publicBaseUrl) return rawUrl;

  let sourceBase: URL;
  let parsed: URL;
  try {
    sourceBase = new URL(baseUrl);
    parsed = new URL(trimmed);
  } catch {
    return rawUrl;
  }

  if (parsed.origin.toLowerCase() !== sourceBase.origin.toLowerCase()) {
    return rawUrl;
  }

  const basePath = sourceBase.pathname.replace(/\/+$/, "");
  const filePrefix = `${basePath}/file/`;
  if (!parsed.pathname.startsWith(filePrefix)) {
    return rawUrl;
  }

  const key = parsed.pathname.slice(filePrefix.length).replace(/^\/+/, "");
  if (!key) return rawUrl;

  const cleanPublicBase = publicBaseUrl.replace(/\/+$/, "");
  return `${cleanPublicBase}/${key}${parsed.search}${parsed.hash}`;
}

/**
 * Builds the public URL for a newly uploaded object when `publicBaseUrl` is
 * configured; falls back to the upstream URL otherwise.
 */
export function buildPublicMediaUrl(
  remotePath: string,
  fallbackUrl: string,
  publicBaseUrl: string,
): string {
  const cleanPrefix = publicBaseUrl.trim().replace(/\/+$/, "");
  const cleanKey = remotePath.trim().replace(/^\/+/, "");
  if (!cleanPrefix || !cleanKey) return fallbackUrl;

  const encodedKey = cleanKey
    .split("/")
    .map((segment) => {
      try {
        return encodeURIComponent(decodeURIComponent(segment));
      } catch {
        return encodeURIComponent(segment);
      }
    })
    .join("/");
  return `${cleanPrefix}/${encodedKey}`;
}

export function readPublicMediaRewriteConfig(
  db: AppDatabase,
): PublicMediaRewriteConfig {
  return getDbCache(db).getOrCompute(["media"], "imagebed:publicRewriteCfg", () => {
    try {
      const row = db
        .select({
          baseUrl: imagebedSetting.baseUrl,
          publicBaseUrl: imagebedSetting.publicBaseUrl,
        })
        .from(imagebedSetting)
        .where(eq(imagebedSetting.id, 1))
        .get();

      const rawBase = row?.baseUrl?.trim() || env.IMAGEBED_BASE_URL || "";
      const rawPublic =
        row?.publicBaseUrl?.trim() || env.IMAGEBED_PUBLIC_BASE_URL || "";

      const baseUrl = rawBase ? normalizeImagebedBaseUrl(rawBase) : "";
      const publicBaseUrl = rawPublic ? normalizePublicBaseUrl(rawPublic) : "";
      return { baseUrl, publicBaseUrl };
    } catch {
      return { baseUrl: "", publicBaseUrl: "" };
    }
  });
}

export function createPublicMediaRewriter(
  db: AppDatabase,
): (url: string) => string {
  const cfg = readPublicMediaRewriteConfig(db);
  if (!cfg.baseUrl || !cfg.publicBaseUrl) {
    return (url: string) => url;
  }
  return (url: string) =>
    rewriteToPublicMediaUrl(url, cfg.baseUrl, cfg.publicBaseUrl);
}
