import "server-only";
import crypto from "node:crypto";
import { createSecretBox } from "@/server/crypto/secret-box";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const MAX_TOTP_REPLAY_ENTRIES = 2048;

const replayStores = new WeakMap<object, Map<string, number>>();
const defaultReplayStore = new Map<string, number>();

function getReplayStore(scopeKey?: object): Map<string, number> {
  if (!scopeKey) return defaultReplayStore;
  let store = replayStores.get(scopeKey);
  if (!store) {
    store = new Map<string, number>();
    replayStores.set(scopeKey, store);
  }
  return store;
}

const totpSecretBox = createSecretBox({
  namespace: "folio-totp",
  prefix: "enc:v1:",
  label: "管理员 2FA 密钥",
});

export function encryptTotpSecret(secretBase32: string): string {
  return totpSecretBox.encrypt(secretBase32);
}

export function decryptTotpSecret(encoded: string): string {
  return totpSecretBox.decrypt(encoded);
}

export function encodeBase32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s=-]/g, "");
  if (!cleaned || !/^[A-Z2-7]+$/.test(cleaned)) {
    throw new Error("Invalid Base32 TOTP secret");
  }
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("Invalid Base32 character");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(byteLength = 20): string {
  return encodeBase32(crypto.randomBytes(byteLength));
}

export function generateTotpCode(
  secretBase32: string,
  timestampMs = Date.now(),
): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / TOTP_STEP_SECONDS);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x1_0000_0000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);

  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

export function findMatchingTotpStep(
  secretBase32: string,
  rawCode: string,
  timestampMs = Date.now(),
  windowSteps = 1,
): number | null {
  const normalized = rawCode.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized)) return null;

  const baseStep = Math.floor(timestampMs / 1000 / TOTP_STEP_SECONDS);
  const targetBuf = Buffer.from(normalized, "utf8");
  for (let offset = -windowSteps; offset <= windowSteps; offset += 1) {
    const step = baseStep + offset;
    const candidate = generateTotpCode(
      secretBase32,
      step * TOTP_STEP_SECONDS * 1000,
    );
    const candidateBuf = Buffer.from(candidate, "utf8");
    if (
      candidateBuf.length === targetBuf.length &&
      crypto.timingSafeEqual(candidateBuf, targetBuf)
    ) {
      return step;
    }
  }
  return null;
}

export function verifyTotpCode(
  secretBase32: string,
  rawCode: string,
  timestampMs = Date.now(),
  windowSteps = 1,
): boolean {
  return (
    findMatchingTotpStep(secretBase32, rawCode, timestampMs, windowSteps) !==
    null
  );
}

/**
 * Verifies a 6-digit TOTP code and prevents replay of the same `(userId, timeStep)`
 * within the acceptance window. Scoped per database instance so isolated tests
 * and separate stores never collide.
 */
export function verifyAndConsumeTotpCode(
  params: {
    userId: number;
    secretBase32: string;
    rawCode: string;
    timestampMs?: number;
    windowSteps?: number;
    scopeKey?: object;
  },
): boolean {
  const timestampMs = params.timestampMs ?? Date.now();
  const windowSteps = params.windowSteps ?? 1;
  const matchedStep = findMatchingTotpStep(
    params.secretBase32,
    params.rawCode,
    timestampMs,
    windowSteps,
  );
  if (matchedStep === null) return false;

  const store = getReplayStore(params.scopeKey);
  const key = `${params.userId}:${matchedStep}`;
  const existingExp = store.get(key);
  if (existingExp !== undefined && existingExp > timestampMs) {
    return false;
  }

  // Prune expired entries opportunistically and enforce bounded map size
  if (store.size >= MAX_TOTP_REPLAY_ENTRIES) {
    for (const [k, exp] of store.entries()) {
      if (exp <= timestampMs) store.delete(k);
    }
    while (store.size >= MAX_TOTP_REPLAY_ENTRIES) {
      const oldest = store.keys().next().value;
      if (oldest === undefined) break;
      store.delete(oldest);
    }
  }

  const expiresAt = (matchedStep + windowSteps + 2) * TOTP_STEP_SECONDS * 1000;
  store.set(key, expiresAt);
  return true;
}

export function buildOtpAuthUri(params: {
  issuer: string;
  accountName: string;
  secret: string;
}): string {
  const issuer = params.issuer.trim() || "Folio";
  const account = params.accountName.trim() || "admin";
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const query = new URLSearchParams({
    secret: params.secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function hashRecoveryCode(rawCode: string): string {
  const normalized = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return crypto
    .createHash("sha256")
    .update(`folio-recovery-v1:${normalized}`)
    .digest("hex");
}

export function generateRecoveryCodes(count = 8): {
  plain: string[];
  hashes: string[];
} {
  const plain: string[] = [];
  const hashes: string[] = [];
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let i = 0; i < count; i += 1) {
    const bytes = crypto.randomBytes(8);
    let code = "";
    for (let j = 0; j < 8; j += 1) {
      code += alphabet[bytes[j]! % alphabet.length];
      if (j === 3) code += "-";
    }
    plain.push(code);
    hashes.push(hashRecoveryCode(code));
  }
  return { plain, hashes };
}

export function consumeRecoveryCode(
  rawCode: string,
  storedHashes: string[],
): { matched: boolean; remainingHashes: string[] } {
  const normalized = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (normalized.length < 8) {
    return { matched: false, remainingHashes: storedHashes };
  }
  const target = Buffer.from(hashRecoveryCode(normalized), "hex");
  let matchedIndex = -1;
  for (let i = 0; i < storedHashes.length; i += 1) {
    const h = storedHashes[i]!;
    if (!/^[a-f0-9]{64}$/i.test(h)) continue;
    const candidate = Buffer.from(h, "hex");
    if (
      candidate.length === target.length &&
      crypto.timingSafeEqual(candidate, target)
    ) {
      matchedIndex = i;
      break;
    }
  }
  if (matchedIndex < 0) {
    return { matched: false, remainingHashes: storedHashes };
  }
  return {
    matched: true,
    remainingHashes: storedHashes.filter((_, idx) => idx !== matchedIndex),
  };
}
