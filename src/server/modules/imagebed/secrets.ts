import "server-only";
import { createSecretBox } from "@/server/crypto/secret-box";

const imagebedSecretBox = createSecretBox({
  namespace: "folio-imagebed",
  prefix: "enc:v1:",
  label: "图床密钥",
});

export function encryptImagebedSecret(plaintext: string): string {
  return imagebedSecretBox.encrypt(plaintext);
}

export function decryptImagebedSecret(encoded: string): string {
  return imagebedSecretBox.decrypt(encoded);
}
