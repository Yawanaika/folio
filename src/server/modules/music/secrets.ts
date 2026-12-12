import "server-only";
import crypto from "node:crypto";
import { env } from "@/server/env";
import { errors } from "@/server/http/errors";

const PREFIX = "enc:v1:";

function deriveKey(): Buffer {
  const secret = env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw errors.validation(
      "请先配置至少 32 个字符的 AUTH_SECRET，网易云 Cookie 才能安全加密保存",
    );
  }
  return crypto
    .createHash("sha256")
    .update(`folio-music-netease:${secret}`)
    .digest();
}

/**
 * Normalizes a pasted Netease cookie value or full Cookie header into a safe
 * single-line `MUSIC_U=...` cookie segment (preventing header injection).
 */
export function normalizeNeteaseCookieInput(raw: string): string {
  const cleaned = raw
    .replace(/[\r\n]+/g, " ")
    .replace(/^cookie\s*:\s*/i, "")
    .trim();
  if (!cleaned) return "";

  const musicUMatch = cleaned.match(/(?:^|;\s*)MUSIC_U=([^;\s]+)/i);
  if (musicUMatch?.[1]) {
    const token = musicUMatch[1].trim();
    if (!token) return "";
    const csrfMatch = cleaned.match(/(?:^|;\s*)__csrf=([^;\s]+)/i);
    return csrfMatch?.[1]
      ? `MUSIC_U=${token}; __csrf=${csrfMatch[1].trim()}`
      : `MUSIC_U=${token}`;
  }

  // If the user pasted raw MUSIC_U value directly (without `key=value` pairs)
  if (!cleaned.includes("=") && !cleaned.includes(";")) {
    const token = cleaned.replace(/\s+/g, "");
    return token ? `MUSIC_U=${token}` : "";
  }

  throw errors.validation(
    "未在输入内容中识别到有效的 MUSIC_U，请直接粘贴 MUSIC_U 的值或包含 MUSIC_U=... 的完整 Cookie",
  );
}

export function buildNeteaseCookieHint(normalizedCookie: string): string {
  const match = normalizedCookie.match(/MUSIC_U=([^;\s]+)/i);
  const token = match?.[1] ?? normalizedCookie;
  if (!token) return "";
  if (token.length <= 10) {
    return `${token.slice(0, 2)}••••${token.slice(-2)}`;
  }
  return `${token.slice(0, 4)}••••${token.slice(-4)}`;
}

export function encryptMusicSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return (
    PREFIX +
    [iv, cipher.getAuthTag(), ciphertext]
      .map((part) => part.toString("base64url"))
      .join(".")
  );
}

export function decryptMusicSecret(encoded: string): string {
  if (!encoded.startsWith(PREFIX)) {
    throw errors.internal("网易云 Cookie 加密格式无效，请在后台重新保存");
  }
  const parts = encoded.slice(PREFIX.length).split(".");
  const ivText = parts[0];
  const tagText = parts[1];
  const ciphertextText = parts[2];
  if (parts.length !== 3 || !ivText || !tagText || !ciphertextText) {
    throw errors.internal("网易云 Cookie 数据损坏，请在后台重新保存");
  }

  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      deriveKey(),
      Buffer.from(ivText, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tagText, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextText, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw errors.internal(
      "无法解密网易云 Cookie，请确认 AUTH_SECRET 与保存时一致",
    );
  }
}
