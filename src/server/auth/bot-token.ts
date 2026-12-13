import "server-only";
import crypto from "node:crypto";

export const MIN_BOT_API_TOKEN_LENGTH = 32;

export function extractBearerToken(
  authHeader: string | null | undefined,
): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  return match?.[1] ?? null;
}

/**
 * Compares the Authorization header Bearer token against the configured
 * BOT_API_TOKEN using constant-time digest equality.
 */
export function verifyBotApiToken(
  authHeader: string | null | undefined,
  configuredToken: string | undefined,
): boolean {
  const expected = configuredToken?.trim();
  if (!expected || expected.length < MIN_BOT_API_TOKEN_LENGTH) {
    return false;
  }

  const provided = extractBearerToken(authHeader);
  if (!provided || provided.length < MIN_BOT_API_TOKEN_LENGTH) {
    return false;
  }

  const expectedDigest = crypto.createHash("sha256").update(expected).digest();
  const providedDigest = crypto.createHash("sha256").update(provided).digest();
  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}
