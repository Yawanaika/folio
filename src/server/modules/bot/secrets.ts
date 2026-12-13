import "server-only";
import { createSecretBox } from "@/server/crypto/secret-box";

const botSecretBox = createSecretBox({
  namespace: "folio-bot",
  prefix: "enc:v1:",
  label: "Telegram Bot 密钥",
});

export function encryptBotSecret(plaintext: string): string {
  return botSecretBox.encrypt(plaintext);
}

export function decryptBotSecret(encoded: string): string {
  return botSecretBox.decrypt(encoded);
}
