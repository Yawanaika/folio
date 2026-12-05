import "server-only";
import { getDb } from "@/server/db/client";
import { createExternalLinksService } from "./service";

export * from "./contracts";
export { createExternalLinksService };

export function getExternalLinksService() {
  return createExternalLinksService(getDb());
}
