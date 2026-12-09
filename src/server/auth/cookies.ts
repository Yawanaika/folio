import { env } from "@/server/env";
import {
  ADMIN_COOKIE,
  ADMIN_SESSION_TTL_SECONDS,
  GITHUB_COOKIE,
  GITHUB_SESSION_TTL_SECONDS,
  GITHUB_STATE_COOKIE,
  GITHUB_STATE_TTL_SECONDS,
  OAUTH_COOKIE,
  OAUTH_SESSION_TTL_SECONDS,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_TTL_SECONDS,
} from "./constants";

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

export function readCookieFromRequest(
  request: Request,
  name: string,
): string | null {
  const raw = request.headers.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key !== name) continue;
    const value = part.slice(eqIdx + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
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

export function buildGithubCookieHeader(token: string): string {
  return serializeCookie(GITHUB_COOKIE, token, {
    maxAge: GITHUB_SESSION_TTL_SECONDS,
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: env.NODE_ENV === "production",
  });
}

export function clearGithubCookieHeader(): string {
  return serializeCookie(GITHUB_COOKIE, "", {
    maxAge: 0,
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: env.NODE_ENV === "production",
  });
}

export function buildGithubStateCookieHeader(state: string): string {
  return serializeCookie(GITHUB_STATE_COOKIE, state, {
    maxAge: GITHUB_STATE_TTL_SECONDS,
    httpOnly: true,
    sameSite: "Lax",
    path: "/api/auth/github",
    secure: env.NODE_ENV === "production",
  });
}

export function clearGithubStateCookieHeader(): string {
  return serializeCookie(GITHUB_STATE_COOKIE, "", {
    maxAge: 0,
    httpOnly: true,
    sameSite: "Lax",
    path: "/api/auth/github",
    secure: env.NODE_ENV === "production",
  });
}

export function buildOAuthCookieHeader(token: string): string {
  return serializeCookie(OAUTH_COOKIE, token, {
    maxAge: OAUTH_SESSION_TTL_SECONDS,
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: env.NODE_ENV === "production",
  });
}

export function clearOAuthCookieHeader(): string {
  return serializeCookie(OAUTH_COOKIE, "", {
    maxAge: 0,
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: env.NODE_ENV === "production",
  });
}

export function buildOAuthStateCookieHeader(token: string): string {
  return serializeCookie(OAUTH_STATE_COOKIE, token, {
    maxAge: OAUTH_STATE_TTL_SECONDS,
    httpOnly: true,
    sameSite: "Lax",
    path: "/api/auth",
    secure: env.NODE_ENV === "production",
  });
}

export function clearOAuthStateCookieHeader(): string {
  return serializeCookie(OAUTH_STATE_COOKIE, "", {
    maxAge: 0,
    httpOnly: true,
    sameSite: "Lax",
    path: "/api/auth",
    secure: env.NODE_ENV === "production",
  });
}
