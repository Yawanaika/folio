import { afterEach, describe, expect, it } from "vitest";
import { env } from "@/server/env";
import { AppError } from "@/server/http/errors";
import { createSecretBox } from "./secret-box";

const originalSecret = env.AUTH_SECRET;

afterEach(() => {
  env.AUTH_SECRET = originalSecret;
});

describe("createSecretBox (AES-256-GCM)", () => {
  const box = createSecretBox({
    namespace: "folio-test-box",
    prefix: "enc:v1:",
    label: "测试密钥",
  });

  it("encrypts and decrypts UTF-8 payloads with randomized IV per call", () => {
    const plaintexts = [
      "",
      "simple-api-token-123",
      "中文密码🔐with\nnewlines\tand symbols!@#",
      "x".repeat(4096),
    ];

    for (const plaintext of plaintexts) {
      const c1 = box.encrypt(plaintext);
      const c2 = box.encrypt(plaintext);
      expect(c1.startsWith("enc:v1:")).toBe(true);
      expect(c2.startsWith("enc:v1:")).toBe(true);
      expect(c1).not.toBe(c2);
      expect(box.decrypt(c1)).toBe(plaintext);
      expect(box.decrypt(c2)).toBe(plaintext);
    }
  });

  it("enforces domain separation across different namespaces", () => {
    const otherBox = createSecretBox({
      namespace: "folio-other-namespace",
      prefix: "enc:v1:",
      label: "其他密钥",
    });

    const encoded = box.encrypt("super-secret");
    expect(() => otherBox.decrypt(encoded)).toThrowError(AppError);
    expect(() => otherBox.decrypt(encoded)).toThrow(/无法解密其他密钥/);
  });

  it("rejects wrong prefix, malformed structure, and invalid IV/AuthTag lengths", () => {
    expect(() => box.decrypt("plain:abc.def.ghi")).toThrow(/加密格式无效/);
    expect(() => box.decrypt("enc:v1:only-one-part")).toThrow(/数据损坏/);
    expect(() => box.decrypt("enc:v1:a.b.c.d")).toThrow(/数据损坏/);
    expect(() => box.decrypt("enc:v1:.tag.cipher")).toThrow(/数据损坏/);

    // Short IV (8 bytes instead of 12) + valid 16-byte tag
    const badIv = Buffer.alloc(8, 1).toString("base64url");
    const validTag = Buffer.alloc(16, 2).toString("base64url");
    expect(() => box.decrypt(`enc:v1:${badIv}.${validTag}.AAAA`)).toThrow(
      /数据损坏/,
    );

    // Valid 12-byte IV + truncated 12-byte tag
    const validIv = Buffer.alloc(12, 1).toString("base64url");
    const badTag = Buffer.alloc(12, 2).toString("base64url");
    expect(() => box.decrypt(`enc:v1:${validIv}.${badTag}.AAAA`)).toThrow(
      /数据损坏/,
    );
  });

  it("rejects tampered ciphertext, IV, or auth tag", () => {
    const encoded = box.encrypt("top-secret-token-value");
    const [ivB64, tagB64, ctB64] = encoded.slice("enc:v1:".length).split(".");

    const flipFirstByte = (b64: string) => {
      const buf = Buffer.from(b64, "base64url");
      buf[0] = (buf[0] ?? 0) ^ 0xff;
      return buf.toString("base64url");
    };

    const tamperedCt = `enc:v1:${ivB64}.${tagB64}.${flipFirstByte(ctB64!)}`;
    const tamperedTag = `enc:v1:${ivB64}.${flipFirstByte(tagB64!)}.${ctB64}`;
    const tamperedIv = `enc:v1:${flipFirstByte(ivB64!)}.${tagB64}.${ctB64}`;

    expect(() => box.decrypt(tamperedCt)).toThrow(/无法解密测试密钥/);
    expect(() => box.decrypt(tamperedTag)).toThrow(/无法解密测试密钥/);
    expect(() => box.decrypt(tamperedIv)).toThrow(/无法解密测试密钥/);
  });

  it("fails decryption when AUTH_SECRET changes and validates minimum secret length", () => {
    const encoded = box.encrypt("persisted-credential");

    env.AUTH_SECRET = "rotated-different-auth-secret-with-at-least-32-chars";
    expect(() => box.decrypt(encoded)).toThrow(/无法解密测试密钥/);

    env.AUTH_SECRET = "too-short";
    expect(() => box.encrypt("abc")).toThrow(/至少 32 个字符/);
    expect(() => box.decrypt(encoded)).toThrow(/至少 32 个字符/);

    env.AUTH_SECRET = undefined;
    expect(() => box.encrypt("abc")).toThrow(/至少 32 个字符/);
  });
});
