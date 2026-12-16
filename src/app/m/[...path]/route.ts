import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { getAdminSession } from "@/server/auth/guard";
import { getDb } from "@/server/db/client";
import { assertPublicImagebedTarget } from "@/server/modules/imagebed/client";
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
 * deployments. In production on `blog.yawanaika.com`, Cloudflare Worker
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

  const db = getDb();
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
  const isBlurredProtected = isRemotePathBlurred(db, decodedRemotePath);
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

  const reqUrl = new URL(request.url);
  const endpoint = new URL(`file/${safePath}`, `${target.baseUrl}/`);
  endpoint.search = reqUrl.search;

  const hostname = new URL(target.baseUrl).hostname
    .replace(/^\[|]$/g, "")
    .toLowerCase();
  const isHttps = endpoint.protocol === "https:";
  const requester = isHttps ? httpsRequest : httpRequest;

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
    const req = requester(
      {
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
        const status = upstreamRes.statusCode ?? 502;
        const headers = new Headers();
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
        headers.set("X-Content-Type-Options", "nosniff");

        if (status === 200 || status === 206) {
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
          if (isBlurredProtected) {
            headers.set("Cache-Control", "private, no-store");
            headers.set("Vary", "Cookie");
          } else if (!headers.has("cache-control")) {
            headers.set("Cache-Control", "public, max-age=2592000, immutable");
          }
        }

        if (method === "HEAD") {
          upstreamRes.resume();
          resolve(new Response(null, { status, headers }));
          return;
        }

        const webStream = Readable.toWeb(upstreamRes) as ReadableStream;
        resolve(new Response(webStream, { status, headers }));
      },
    );

    const timer = setTimeout(() => {
      req.destroy(new Error("Upstream media proxy timeout"));
    }, UPSTREAM_TIMEOUT_MS);
    req.once("close", () => clearTimeout(timer));
    req.on("error", () => {
      clearTimeout(timer);
      resolve(new Response("Upstream media error", { status: 502 }));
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
