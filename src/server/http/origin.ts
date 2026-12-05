import { env } from "@/server/env";
import { errors } from "./errors";

/**
 * CSRF protection for cookie-authenticated or browser-initiated write routes.
 *
 * When an Origin header is present, it must match either the request Host or
 * the configured FRONTEND_ORIGIN. Sec-Fetch-Site must also not indicate a
 * cross-site request.
 */
export function assertSameOrigin(request: Request): void {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    throw errors.forbidden("跨站请求被拒绝");
  }

  const origin = request.headers.get("origin");
  if (!origin) return;

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw errors.forbidden("非法 Origin");
  }

  const host = request.headers.get("host");
  const configuredOrigin = new URL(env.FRONTEND_ORIGIN).origin;
  const hostMatches = host !== null && parsed.host === host;

  if (!hostMatches && parsed.origin !== configuredOrigin) {
    throw errors.forbidden("跨站请求被拒绝");
  }
}
