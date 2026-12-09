import "server-only";
import crypto from "node:crypto";
import { env } from "@/server/env";
import { errors } from "@/server/http/errors";
import { decryptGithubSecret } from "@/server/modules/github-auth/secrets";

const PREFIX_V2 = "enc:v2:";
const PREFIX_V1 = "enc:v1:";

function deriveKeyV2(): Buffer {
  const secret = env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw errors.validation(
      "请先配置至少 32 个字符的 AUTH_SECRET，第三方登录密钥才能安全加密保存",
    );
  }
  return crypto
    .createHash("sha256")
    .update(`folio-unified-oauth:${secret}`)
    .digest();
}

export function encryptOAuthSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKeyV2(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return (
    PREFIX_V2 +
    [iv, cipher.getAuthTag(), ciphertext]
      .map((part) => part.toString("base64url"))
      .join(".")
  );
}

export function decryptOAuthSecret(encoded: string): string {
  if (encoded.startsWith(PREFIX_V1)) {
    return decryptGithubSecret(encoded);
  }
  if (!encoded.startsWith(PREFIX_V2)) {
    throw errors.internal("第三方登录密钥加密格式无效，请在后台重新保存");
  }

  const parts = encoded.slice(PREFIX_V2.length).split(".");
  const ivText = parts[0];
  const tagText = parts[1];
  const ciphertextText = parts[2];
  if (parts.length !== 3 || !ivText || !tagText || !ciphertextText) {
    throw errors.internal("第三方登录密钥数据损坏，请在后台重新保存");
  }

  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      deriveKeyV2(),
      Buffer.from(ivText, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tagText, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextText, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw errors.internal(
      "无法解密第三方登录密钥，请确认 AUTH_SECRET 与保存时一致",
    );
  }
}
