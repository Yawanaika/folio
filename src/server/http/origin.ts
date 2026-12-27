import { env } from "@/server/env";
import { errors } from "./errors";

export function collectAllowedOrigins(request: Request): Set<string> {
  const allowed = new Set<string>([new URL(env.FRONTEND_ORIGIN).origin]);
  if (env.SITE_URL) {
    allowed.add(new URL(env.SITE_URL).origin);
  }

  const host = request.headers.get("host")?.trim();
  if (host) {
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    let reqProto: string | null = null;
    try {
      reqProto = new URL(request.url).protocol.replace(/:$/, "").toLowerCase();
    } catch {
      reqProto = null;
    }
    const proto =
      forwardedProto === "https" || forwardedProto === "http"
        ? forwardedProto
        : reqProto === "https" || reqProto === "http"
          ? reqProto
          : null;
    if (proto) {
      try {
        allowed.add(new URL(`${proto}://${host}`).origin);
      } catch {
        // Ignore malformed host header.
      }
    }
  }

  return allowed;
}

function assertAllowedOriginHeader(
  headerValue: string,
  allowedOrigins: Set<string>,
): void {
  let parsed: URL;
  try {
    parsed = new URL(headerValue);
  } catch {
    throw errors.forbidden("非法 Origin");
  }
  if (!allowedOrigins.has(parsed.origin)) {
    throw errors.forbidden("跨站请求被拒绝");
  }
}

/**
 * CSRF protection for cookie-authenticated or browser-initiated write routes.
 *
 * - Rejects any explicit cross-site `Sec-Fetch-Site`.
 * - Compares full `Origin` (including scheme + host + port) against configured
 *   site origins and the request's own scheme+host.
 * - For cookie-carrying requests without Bearer auth, requires an explicit
 *   same-origin signal (`Origin`, `Referer`, or `Sec-Fetch-Site: same-origin`).
 */
export function assertSameOrigin(request: Request): void {
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    throw errors.forbidden("跨站请求被拒绝");
  }

  const allowedOrigins = collectAllowedOrigins(request);
  const origin = request.headers.get("origin")?.trim();
  if (origin) {
    assertAllowedOriginHeader(origin, allowedOrigins);
    return;
  }

  const hasCookie = Boolean(request.headers.get("cookie")?.trim());
  const hasBearer = /^\s*Bearer\s+\S+/i.test(
    request.headers.get("authorization") ?? "",
  );
  if (!hasCookie || hasBearer) {
    return;
  }

  if (fetchSite === "same-origin") {
    return;
  }

  const referer = request.headers.get("referer")?.trim();
  if (referer) {
    assertAllowedOriginHeader(referer, allowedOrigins);
    return;
  }

  throw errors.forbidden("缺少同源校验请求头，跨站请求被拒绝");
}
