import "server-only";
import { getDb } from "@/server/db/client";
import { createBotService } from "./service";

export function getBotService() {
  return createBotService(getDb());
}

export * from "./contracts";
export { createBotService, testBotWebhookConnection } from "./service";
export { assertSafeBotWebhookTarget } from "./webhook-guard";
