import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { eq, inArray } from "drizzle-orm";
import {
  getRequestContentAccessContext,
  hasContentAccess,
} from "@/server/auth/content-unlock";
import { getAdminSession } from "@/server/auth/guard";
import { getDb } from "@/server/db/client";
import { album, photo } from "@/server/db/schema";
import { AppError } from "@/server/http/errors";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import {
  assertPublicImagebedTarget,
  getImagebedHttpAgents,
} from "@/server/modules/imagebed/client";
import { readPublicMediaRewriteConfig } from "@/server/modules/imagebed/public-url";
import { isRemotePathBlurred } from "@/server/modules/media/blur";
import { getOAuthService } from "@/server/modules/oauth";

export const dynamic = "force-dynamic";

const UPSTREAM_TIMEOUT_MS = 20_000;

const SAFE_INLINE_EXACT = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "image/bmp",
  "application/octet-stream",
]);

function isSafeInlineMime(mime: string): boolean {
  if (!mime) return false;
  if (SAFE_INLINE_EXACT.has(mime)) return true;
  return (
    mime.startsWith("video/") ||
    mime.startsWith("audio/") ||
    mime.startsWith("font/")
  );
}

function validateSegments(segments: string[]): string | null {
  if (!segments || segments.length === 0) return null;
  const first = segments[0]?.toLowerCase() ?? "";
  if (
    first === "api" ||
    first === "upload" ||
    first === "admin" ||
    first === "manage"
  ) {
    return null;
  }
  const encoded: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || seg.includes("\\") || seg.includes("\0")) {
      return null;
    }
    encoded.push(encodeURIComponent(seg));
  }
  return encoded.join("/");
}

/**
 * Same-origin media proxy fallback for local development or non-Cloudflare
 * deployments. In production on `blog.example.com`, Cloudflare Worker
 * `folio-media-proxy` intercepts `/m/*` directly at the edge via Service Binding.
 */
async function proxyMediaRequest(
  request: Request,
  segments: string[],
  method: "GET" | "HEAD",
): Promise<Response> {
  const safePath = validateSegments(segments);
  if (!safePath) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    enforceRateLimit(request, rateLimits.mediaFile);
  } catch (err) {
    if (err instanceof AppError && err.status === 429) {
      const retryAfterMs =
        typeof err.details === "object" &&
        err.details !== null &&
        "retryAfterMs" in err.details &&
        typeof (err.details as { retryAfterMs?: unknown }).retryAfterMs ===
          "number"
          ? (err.details as { retryAfterMs: number }).retryAfterMs
          : 1000;
      return new Response("Too Many Requests", {
        status: 429,
        headers: {
          "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
          "Cache-Control": "no-store",
        },
      });
    }
    throw err;
  }

  const db = getDb();
  const rawRemotePath = segments.join("/").replace(/^\/+/, "");
  const decodedRemotePath = segments
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    })
    .join("/")
    .replace(/^\/+/, "");
  const pathCandidates =
    decodedRemotePath !== rawRemotePath
      ? [rawRemotePath, decodedRemotePath]
      : [rawRemotePath];
  const isBlurredProtected =
    isRemotePathBlurred(db, rawRemotePath) ||
    (decodedRemotePath !== rawRemotePath &&
      isRemotePathBlurred(db, decodedRemotePath));
  if (isBlurredProtected) {
    const [oauthUser, admin] = await Promise.all([
      getOAuthService().userFromRequest(request),
      getAdminSession(),
    ]);
    if (!oauthUser && !admin) {
      return new Response("Unauthorized", {
        status: 401,
        headers: {
          "Cache-Control": "no-store",
          Vary: "Cookie",
        },
      });
    }
  }

  let isAlbumAccessRestricted = false;
  const albumPhotos = db
    .select({
      albumId: album.id,
      isPublic: album.isPublic,
      visibility: album.visibility,
      accessPasswordHash: album.accessPasswordHash,
    })
    .from(photo)
    .innerJoin(album, eq(photo.albumId, album.id))
    .where(inArray(photo.remotePath, pathCandidates))
    .all();
  if (albumPhotos.length > 0) {
    const hasOpenPublicAlbum = albumPhotos.some(
      (row) => row.isPublic && row.visibility === "public",
    );
    if (!hasOpenPublicAlbum) {
      isAlbumAccessRestricted = true;
      const accessCtx = await getRequestContentAccessContext(request);
      const allowed = albumPhotos.some((row) => {
        if (!row.isPublic) return accessCtx.isAdmin;
        return hasContentAccess({
          targetType: "album",
          id: row.albumId,
          visibility: row.visibility,
          accessPasswordHash: row.accessPasswordHash,
          context: accessCtx,
        });
      });
      if (!allowed) {
        return new Response("Forbidden", {
          status: 403,
          headers: {
            "Cache-Control": "no-store",
            Vary: "Cookie",
          },
        });
      }
    }
  }

  const cfg = readPublicMediaRewriteConfig(db);
  if (!cfg.baseUrl) {
    return new Response("Media upstream not configured", { status: 404 });
  }

  let target;
  try {
    target = await assertPublicImagebedTarget(cfg.baseUrl);
  } catch {
    return new Response("Invalid media upstream", { status: 502 });
  }

  const pinned = target.addresses[0];
  if (!pinned) {
    return new Response("Upstream unreachable", { status: 502 });
  }

  const endpoint = new URL(`file/${safePath}`, `${target.baseUrl}/`);

  const hostname = new URL(target.baseUrl).hostname
    .replace(/^\[|]$/g, "")
    .toLowerCase();
  const isHttps = endpoint.protocol === "https:";
  const requester = isHttps ? httpsRequest : httpRequest;
  const { httpAgent, httpsAgent } = getImagebedHttpAgents();

  const fwdHeaders: Record<string, string> = {
    Host: endpoint.host,
  };
  for (const h of [
    "range",
    "if-none-match",
    "if-modified-since",
    "accept",
  ]) {
    const val = request.headers.get(h);
    if (val) fwdHeaders[h] = val;
  }

  return new Promise<Response>((resolve) => {
    let settled = false;
    const finish = (response: Response) => {
      if (settled) return;
      settled = true;
      resolve(response);
    };

    const req = requester(
      {
        agent: isHttps ? httpsAgent : httpAgent,
        protocol: endpoint.protocol,
        hostname: pinned.address,
        family: pinned.family,
        port: endpoint.port || undefined,
        method,
        path: endpoint.pathname + endpoint.search,
        ...(isHttps && !isIP(hostname) ? { servername: hostname } : {}),
        headers: fwdHeaders,
      },
      (upstreamRes) => {
        // Headers received: clear connect/TTFB timeout so large video streams aren't cut at 20s.
        clearTimeout(timer);
        upstreamRes.setTimeout(30_000, () => {
          upstreamRes.destroy(new Error("Upstream media stream idle timeout"));
        });

        const onClientAbort = () => {
          upstreamRes.destroy();
          req.destroy();
        };
        if (request.signal.aborted) {
          onClientAbort();
          finish(new Response(null, { status: 499 }));
          return;
        }
        request.signal.addEventListener("abort", onClientAbort, { once: true });
        upstreamRes.once("close", () => {
          request.signal.removeEventListener("abort", onClientAbort);
        });

        const status = upstreamRes.statusCode ?? 502;
        const headers = new Headers();
        headers.set("X-Content-Type-Options", "nosniff");

        // Never stream arbitrary upstream non-200/206 bodies (such as HTML error pages)
        // on Folio's primary origin.
        if (status !== 200 && status !== 206) {
          upstreamRes.resume();
          if (status === 304) {
            for (const name of ["etag", "last-modified", "cache-control", "vary"]) {
              const val = upstreamRes.headers[name];
              if (typeof val === "string") headers.set(name, val);
            }
          }
          headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
          if (isBlurredProtected) {
            headers.set("Cache-Control", "private, no-store");
            headers.set("Vary", "Cookie");
          } else if (status !== 304) {
            headers.set("Cache-Control", "no-store");
          }
          if (status === 304 || method === "HEAD") {
            finish(new Response(null, { status, headers }));
            return;
          }
          headers.set("Content-Type", "text/plain; charset=utf-8");
          finish(
            new Response(status === 404 ? "Not Found" : "Upstream media error", {
              status: status >= 400 && status < 600 ? status : 502,
              headers,
            }),
          );
          return;
        }

        const passthrough = [
          "content-type",
          "content-length",
          "content-range",
          "accept-ranges",
          "etag",
          "last-modified",
          "cache-control",
          "vary",
        ];
        for (const name of passthrough) {
          const val = upstreamRes.headers[name];
          if (typeof val === "string") headers.set(name, val);
          else if (Array.isArray(val) && val.length > 0) {
            headers.set(name, val.join(", "));
          }
        }

        const mime = (headers.get("content-type") ?? "")
          .split(";")[0]!
          .trim()
          .toLowerCase();
        if (mime === "image/svg+xml") {
          headers.set(
            "Content-Security-Policy",
            "default-src 'none'; style-src 'unsafe-inline'; sandbox",
          );
        } else if (!isSafeInlineMime(mime)) {
          headers.set("Content-Disposition", "attachment");
          headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
        }
        if (isBlurredProtected || isAlbumAccessRestricted) {
          headers.set("Cache-Control", "private, no-store");
          headers.set("Vary", "Cookie");
        } else if (!headers.has("cache-control")) {
          headers.set("Cache-Control", "public, max-age=2592000, immutable");
        }

        if (method === "HEAD") {
          upstreamRes.resume();
          finish(new Response(null, { status, headers }));
          return;
        }

        const webStream = Readable.toWeb(upstreamRes) as ReadableStream;
        finish(new Response(webStream, { status, headers }));
      },
    );

    const onPreHeaderAbort = () => {
      clearTimeout(timer);
      req.destroy();
      finish(new Response(null, { status: 499 }));
    };
    request.signal.addEventListener("abort", onPreHeaderAbort, { once: true });

    const timer = setTimeout(() => {
      req.destroy(new Error("Upstream media proxy timeout"));
    }, UPSTREAM_TIMEOUT_MS);
    req.once("close", () => {
      clearTimeout(timer);
      request.signal.removeEventListener("abort", onPreHeaderAbort);
    });
    req.on("error", () => {
      clearTimeout(timer);
      finish(new Response("Upstream media error", { status: 502 }));
    });
    req.end();
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return proxyMediaRequest(request, path, "GET");
}

export async function HEAD(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return proxyMediaRequest(request, path, "HEAD");
}
