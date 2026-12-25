import crypto from "node:crypto";
import { z } from "zod";

const flag = z.preprocess(
  (value) => value === true || value === "1" || value === "true",
  z.boolean(),
);

const optionalString = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.url().optional(),
);

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_PATH: z.string().min(1).default("./data/folio.db"),
  BACKUP_DIR: z.string().min(1).default("./backups"),
  FRONTEND_ORIGIN: z.url().default("http://localhost:3000"),
  SITE_URL: optionalUrl,
  TRUSTED_PROXY_HEADER: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    z
      .enum(["x-real-ip", "cf-connecting-ip", "x-forwarded-for", "none"])
      .default("x-real-ip"),
  ),
  AUTH_SECRET: optionalString,
  VISITOR_SALT: optionalString,
  SITE_READ_ONLY: flag,

  // Optional CloudFlare-ImgBed fallback defaults
  IMAGEBED_BASE_URL: optionalUrl,
  IMAGEBED_PUBLIC_BASE_URL: optionalString,
  IMAGEBED_AUTH_MODE: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    z.enum(["token", "authCode"]).optional(),
  ),
  IMAGEBED_API_SECRET: optionalString,
  IMAGEBED_UPLOAD_CHANNEL: optionalString,
  IMAGEBED_CHANNEL_NAME: optionalString,
  IMAGEBED_UPLOAD_FOLDER: optionalString,

  // Optional Telegram Bot (doro-bot) integration
  BOT_API_TOKEN: optionalString,
  BOT_WEBHOOK_URL: optionalUrl,
  BOT_WEBHOOK_SECRET: optionalString,
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables", z.flattenError(parsed.error));
  throw new Error("Invalid environment variables");
}

export const env = parsed.data;

export function getPublicSiteUrl(): string {
  return (env.SITE_URL ?? env.FRONTEND_ORIGIN).replace(/\/+$/, "");
}

let cachedAuthSecretBytes: Uint8Array | null = null;
let cachedVisitorSalt: string | null = null;

/**
 * AUTH_SECRET is checked lazily so `next build` and read-only pages do not
 * require auth configuration.
 */
export function getAuthSecret(): Uint8Array {
  if (cachedAuthSecretBytes) return cachedAuthSecretBytes;
  const secret = env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "AUTH_SECRET is required and must be at least 32 characters. Generate one with: openssl rand -base64 48",
    );
  }
  cachedAuthSecretBytes = new TextEncoder().encode(secret);
  return cachedAuthSecretBytes;
}

/**
 * Salt used to anonymize visitor keys (views/likes deduplication).
 * Falls back to a key derived from AUTH_SECRET when VISITOR_SALT is unset.
 */
export function getVisitorSalt(): string {
  if (cachedVisitorSalt) return cachedVisitorSalt;
  if (env.VISITOR_SALT && env.VISITOR_SALT.length >= 16) {
    cachedVisitorSalt = env.VISITOR_SALT;
    return cachedVisitorSalt;
  }
  const secret = env.AUTH_SECRET;
  if (secret && secret.length >= 32) {
    cachedVisitorSalt = crypto
      .createHash("sha256")
      .update(`folio-visitor-salt:${secret}`)
      .digest("hex");
    return cachedVisitorSalt;
  }
  if (env.NODE_ENV !== "production") {
    cachedVisitorSalt = "folio-dev-visitor-salt-not-for-production";
    return cachedVisitorSalt;
  }
  throw new Error(
    "VISITOR_SALT (at least 16 chars) or AUTH_SECRET (at least 32 chars) is required in production.",
  );
}
