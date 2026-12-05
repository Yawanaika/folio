import { env } from "@/server/env";
import { ADMIN_COOKIE, ADMIN_SESSION_TTL_SECONDS } from "./constants";

function serializeCookie(
  name: string,
  value: string,
  options: { maxAge: number; httpOnly: boolean; sameSite: "Lax"; path: string; secure: boolean },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${options.maxAge}`,
    `SameSite=${options.sameSite}`,
  ];
  if (options.httpOnly) parts.push("HttpOnly");
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

export function buildAdminCookieHeader(token: string): string {
  return serializeCookie(ADMIN_COOKIE, token, {
    maxAge: ADMIN_SESSION_TTL_SECONDS,
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: env.NODE_ENV === "production",
  });
}

export function clearAdminCookieHeader(): string {
  return serializeCookie(ADMIN_COOKIE, "", {
    maxAge: 0,
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: env.NODE_ENV === "production",
  });
}
