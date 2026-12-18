import "server-only";
import crypto from "node:crypto";
import { env } from "@/server/env";
import { errors } from "@/server/http/errors";

export interface SecretBoxOptions {
  /** Domain separation namespace mixed into SHA-256 key derivation. */
  namespace: string;
  /** Version prefix prepended to serialized ciphertexts (e.g. "enc:v1:"). */
  prefix: string;
  /** User-facing Chinese label used in validation / decryption error messages. */
  label: string;
}

export interface SecretBox {
  prefix: string;
  encrypt(plaintext: string): string;
  decrypt(encoded: string): string;
}

export function createSecretBox(options: SecretBoxOptions): SecretBox {
  const { namespace, prefix, label } = options;

  function deriveKey(): Buffer {
    const secret = env.AUTH_SECRET;
    if (!secret || secret.length < 32) {
      throw errors.validation(
        `请先配置至少 32 个字符的 AUTH_SECRET，${label}才能安全加密保存`,
      );
    }
    return crypto
      .createHash("sha256")
      .update(`${namespace}:${secret}`)
      .digest();
  }

  return {
    prefix,

    encrypt(plaintext: string): string {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(), iv);
      const ciphertext = Buffer.concat([
        cipher.update(plaintext, "utf8"),
        cipher.final(),
      ]);
      return (
        prefix +
        [iv, cipher.getAuthTag(), ciphertext]
          .map((part) => part.toString("base64url"))
          .join(".")
      );
    },

    decrypt(encoded: string): string {
      if (!encoded.startsWith(prefix)) {
        throw errors.internal(`${label}加密格式无效，请在后台重新保存`);
      }
      const parts = encoded.slice(prefix.length).split(".");
      const ivText = parts[0];
      const tagText = parts[1];
      const ciphertextText = parts[2];
      if (
        parts.length !== 3 ||
        !ivText ||
        !tagText ||
        ciphertextText === undefined
      ) {
        throw errors.internal(`${label}数据损坏，请在后台重新保存`);
      }

      const iv = Buffer.from(ivText, "base64url");
      const tag = Buffer.from(tagText, "base64url");
      if (iv.length !== 12 || tag.length !== 16) {
        throw errors.internal(`${label}数据损坏，请在后台重新保存`);
      }

      try {
        const decipher = crypto.createDecipheriv(
          "aes-256-gcm",
          deriveKey(),
          iv,
        );
        decipher.setAuthTag(tag);
        return Buffer.concat([
          decipher.update(Buffer.from(ciphertextText, "base64url")),
          decipher.final(),
        ]).toString("utf8");
      } catch {
        throw errors.internal(
          `无法解密${label}，请确认 AUTH_SECRET 与保存时一致`,
        );
      }
    },
  };
}
