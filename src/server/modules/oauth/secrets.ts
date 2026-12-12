import "server-only";
import { createSecretBox } from "@/server/crypto/secret-box";

const oauthSecretBoxV2 = createSecretBox({
  namespace: "folio-unified-oauth",
  prefix: "enc:v2:",
  label: "第三方登录密钥",
});

// Backward compatibility for GitHub secrets encrypted before unified OAuth (enc:v1:).
const legacyGithubSecretBoxV1 = createSecretBox({
  namespace: "folio-github-oauth",
  prefix: "enc:v1:",
  label: "GitHub Client Secret",
});

export function encryptOAuthSecret(plaintext: string): string {
  return oauthSecretBoxV2.encrypt(plaintext);
}

export function decryptOAuthSecret(encoded: string): string {
  if (encoded.startsWith(legacyGithubSecretBoxV1.prefix)) {
    return legacyGithubSecretBoxV1.decrypt(encoded);
  }
  return oauthSecretBoxV2.decrypt(encoded);
}
