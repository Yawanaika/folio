import "server-only";
import { createSecretBox } from "@/server/crypto/secret-box";

const bangumiSecretBox = createSecretBox({
  namespace: "folio-anime-bangumi",
  prefix: "enc:v1:",
  label: "Bangumi Access Token",
});

/**
 * Strips leading `Bearer ` prefix and line breaks so the token is safe to send
 * in an `Authorization` header.
 */
export function normalizeBangumiTokenInput(raw: string): string {
  return raw
    .replace(/[\r\n]+/g, "")
    .replace(/^bearer\s+/i, "")
    .trim();
}

export function buildBangumiTokenHint(token: string): string {
  const clean = token.trim();
  if (!clean) return "";
  if (clean.length <= 10) {
    return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function encryptBangumiToken(plaintext: string): string {
  return bangumiSecretBox.encrypt(plaintext);
}

export function decryptBangumiToken(encoded: string): string {
  return bangumiSecretBox.decrypt(encoded);
}
