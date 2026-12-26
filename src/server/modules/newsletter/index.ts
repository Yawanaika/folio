import "server-only";
import { getDb } from "@/server/db/client";
import { createNewsletterService } from "./service";

export function getNewsletterService() {
  return createNewsletterService(getDb());
}

export * from "./contracts";
export { createNewsletterService } from "./service";
