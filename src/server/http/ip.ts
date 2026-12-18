import crypto from "node:crypto";
import { env, getVisitorSalt } from "@/server/env";

const BOT_UA_PATTERN =
  /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|headlesschrome|lighthouse|curl|wget|python-requests/i;

export type TrustedProxyHeaderMode =
  | "x-real-ip"
  | "cf-connecting-ip"
  | "x-forwarded-for"
  | "none";

/**
 * Resolves the client IP strictly from the configured edge-proxy header so
 * spoofed headers (e.g. forged `CF-Connecting-IP` behind a plain Caddy proxy)
 * cannot bypass rate limits or inflate deduplicated counters.
 */
export function getClientIp(
  request: Request,
  mode: TrustedProxyHeaderMode = env.TRUSTED_PROXY_HEADER,
): string {
  if (mode === "cf-connecting-ip") {
    const cfIp = request.headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return cfIp;
  } else if (mode === "x-real-ip") {
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
  } else if (mode === "x-forwarded-for") {
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
      const hops = forwarded
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
      const rightmost = hops[hops.length - 1];
      if (rightmost) return rightmost;
    }
  }

  return "127.0.0.1";
}

export function isBotUserAgent(request: Request): boolean {
  const ua = request.headers.get("user-agent")?.trim() ?? "";
  if (!ua) return true;
  return BOT_UA_PATTERN.test(ua);
}

/**
 * Produces an anonymized, salted fingerprint for views/likes deduplication.
 * Raw IP addresses are never persisted to SQLite.
 */
export function buildVisitorKey(request: Request): string {
  const ip = getClientIp(request);
  const ua = (request.headers.get("user-agent") ?? "").slice(0, 256);
  const lang = (request.headers.get("accept-language") ?? "").slice(0, 128);
  const salt = getVisitorSalt();

  return crypto
    .createHmac("sha256", salt)
    .update(`${ip}|${ua}|${lang}`)
    .digest("hex")
    .slice(0, 40);
}
