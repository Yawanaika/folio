import "server-only";
import { createSecretBox } from "@/server/crypto/secret-box";

const githubSecretBox = createSecretBox({
  namespace: "folio-github-oauth",
  prefix: "enc:v1:",
  label: "GitHub Client Secret",
});

export function encryptGithubSecret(plaintext: string): string {
  return githubSecretBox.encrypt(plaintext);
}

export function decryptGithubSecret(encoded: string): string {
  return githubSecretBox.decrypt(encoded);
}
