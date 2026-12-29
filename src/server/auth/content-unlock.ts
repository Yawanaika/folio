import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { ContentVisibility } from "@/server/db/schema";
import { env, getAuthSecret } from "@/server/env";
import { GITHUB_COOKIE, OAUTH_COOKIE } from "./constants";
import { readCookieFromRequest } from "./cookies";
import { getAdminSession } from "./guard";
import { verifyGithubToken, verifyOAuthToken } from "./session";

export const CONTENT_UNLOCK_COOKIE = "folio_unlock";
const CONTENT_UNLOCK_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const MAX_STORED_GRANTS = 64;

export interface ContentAccessContext {
  isAdmin: boolean;
  isVisitorAuthenticated: boolean;
  unlockGrants: Set<string>;
}

/**
 * Synchronous scrypt hash for per-post/memo access passphrases.
 * Uses N=16384, r=8, p=1 (~15ms) with random 16-byte salt.
 */
export function hashContentPasswordSync(password: string): string {
  const clean = password.trim();
  if (!clean) return "";
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto
    .scryptSync(clean, salt, 32, { N: 16384, r: 8, p: 1 })
    .toString("hex");
  return `pw:v1:${salt}:${derived}`;
}

export function verifyContentPasswordSync(
  password: string,
  storedHash: string,
): boolean {
  const clean = password.trim();
  if (!clean || !storedHash || !storedHash.startsWith("pw:v1:")) {
    return false;
  }
  const parts = storedHash.split(":");
  if (parts.length !== 4 || !parts[2] || !parts[3]) return false;
  try {
    const derived = crypto.scryptSync(clean, parts[2], 32, {
      N: 16384,
      r: 8,
      p: 1,
    });
    const expected = Buffer.from(parts[3], "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Generates an item-scoped unlock grant key bound to the current password hash
 * prefix so changing the passphrase immediately revokes existing unlock cookies.
 */
export type ContentUnlockTargetType = "post" | "memo" | "album";

export function makeUnlockGrantKey(
  targetType: ContentUnlockTargetType,
  id: number,
  passwordHash: string,
): string {
  const prefix = targetType === "post" ? "p" : targetType === "memo" ? "m" : "a";
  const hashVer = crypto
    .createHash("sha256")
    .update(passwordHash || "")
    .digest("hex")
    .slice(0, 8);
  return `${prefix}:${id}:${hashVer}`;
}

function signGrantsPayload(encoded: string): string {
  return crypto
    .createHmac("sha256", getAuthSecret())
    .update(`folio-content-unlock:${encoded}`)
    .digest("base64url");
}

export function parseUnlockCookie(
  raw: string | null | undefined,
  nowSec = Math.floor(Date.now() / 1000),
): Set<string> {
  const grants = new Set<string>();
  if (!raw) return grants;
  const dot = raw.indexOf(".");
  if (dot <= 0) return grants;
  const encoded = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = signGrantsPayload(encoded);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return grants;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === "string" && item.length <= 40) {
          grants.add(item);
        }
      }
    } else if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
    ) {
      const obj = parsed as { exp?: unknown; grants?: unknown };
      if (typeof obj.exp !== "number" || !Number.isFinite(obj.exp) || obj.exp <= nowSec) {
        return new Set();
      }
      if (Array.isArray(obj.grants)) {
        for (const item of obj.grants) {
          if (typeof item === "string" && item.length <= 40) {
            grants.add(item);
          }
        }
      }
    }
  } catch {
    return new Set();
  }
  return grants;
}

export function serializeUnlockCookieValue(
  grants: Iterable<string>,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const list = [...new Set(grants)].slice(-MAX_STORED_GRANTS);
  const payload = {
    v: 2,
    exp: nowSec + CONTENT_UNLOCK_TTL_SECONDS,
    grants: list,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = signGrantsPayload(encoded);
  return `${encoded}.${sig}`;
}

export function buildContentUnlockCookieHeader(
  existingRaw: string | null | undefined,
  grantKey: string,
): string {
  const grants = parseUnlockCookie(existingRaw);
  grants.add(grantKey);
  const value = serializeUnlockCookieValue(grants);
  const parts = [
    `${CONTENT_UNLOCK_COOKIE}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${CONTENT_UNLOCK_TTL_SECONDS}`,
    "SameSite=Lax",
    "HttpOnly",
  ];
  if (env.NODE_ENV === "production") {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function hasContentAccess(params: {
  targetType: ContentUnlockTargetType;
  id: number;
  visibility: ContentVisibility | null | undefined;
  accessPasswordHash: string | null | undefined;
  context: ContentAccessContext;
}): boolean {
  const vis = params.visibility ?? "public";
  if (vis === "public") return true;
  if (params.context.isAdmin) return true;
  if (vis === "auth") {
    return params.context.isVisitorAuthenticated;
  }
  if (vis === "password") {
    if (!params.accessPasswordHash) return false;
    const key = makeUnlockGrantKey(
      params.targetType,
      params.id,
      params.accessPasswordHash,
    );
    return params.context.unlockGrants.has(key);
  }
  return false;
}

export async function getServerContentAccessContext(): Promise<ContentAccessContext> {
  const [admin, cookieStore] = await Promise.all([
    getAdminSession(),
    cookies(),
  ]);
  const unlockRaw = cookieStore.get(CONTENT_UNLOCK_COOKIE)?.value;
  const unlockGrants = parseUnlockCookie(unlockRaw);

  let isVisitorAuthenticated = Boolean(admin);
  if (!isVisitorAuthenticated) {
    const oauthToken = cookieStore.get(OAUTH_COOKIE)?.value;
    if (oauthToken && (await verifyOAuthToken(oauthToken))) {
      isVisitorAuthenticated = true;
    } else {
      const ghToken = cookieStore.get(GITHUB_COOKIE)?.value;
      if (ghToken && (await verifyGithubToken(ghToken))) {
        isVisitorAuthenticated = true;
      }
    }
  }

  return {
    isAdmin: Boolean(admin),
    isVisitorAuthenticated,
    unlockGrants,
  };
}

export async function getRequestContentAccessContext(
  request: Request,
): Promise<ContentAccessContext> {
  const admin = await getAdminSession();
  const unlockRaw = readCookieFromRequest(request, CONTENT_UNLOCK_COOKIE);
  const unlockGrants = parseUnlockCookie(unlockRaw);

  let isVisitorAuthenticated = Boolean(admin);
  if (!isVisitorAuthenticated) {
    const oauthToken = readCookieFromRequest(request, OAUTH_COOKIE);
    if (oauthToken && (await verifyOAuthToken(oauthToken))) {
      isVisitorAuthenticated = true;
    } else {
      const ghToken = readCookieFromRequest(request, GITHUB_COOKIE);
      if (ghToken && (await verifyGithubToken(ghToken))) {
        isVisitorAuthenticated = true;
      }
    }
  }

  return {
    isAdmin: Boolean(admin),
    isVisitorAuthenticated,
    unlockGrants,
  };
}
