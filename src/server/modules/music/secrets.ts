import "server-only";
import { createSecretBox } from "@/server/crypto/secret-box";
import { errors } from "@/server/http/errors";

const musicSecretBox = createSecretBox({
  namespace: "folio-music-netease",
  prefix: "enc:v1:",
  label: "网易云 Cookie",
});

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
  return musicSecretBox.encrypt(plaintext);
}

export function decryptMusicSecret(encoded: string): string {
  return musicSecretBox.decrypt(encoded);
}
