import crypto from "node:crypto";
import { getVisitorSalt } from "@/server/env";

const BOT_UA_PATTERN =
  /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|headlesschrome|lighthouse|curl|wget|python-requests/i;

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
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
