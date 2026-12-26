import "server-only";
import { getDb } from "@/server/db/client";
import { createRedirectsService } from "./service";

export function getRedirectsService() {
  return createRedirectsService(getDb());
}

export * from "./contracts";
export { createRedirectsService } from "./service";
