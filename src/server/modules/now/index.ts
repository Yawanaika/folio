import "server-only";
import { getDb } from "@/server/db/client";
import { createNowService } from "./service";

export function getNowService() {
  return createNowService(getDb());
}

export * from "./contracts";
export { createNowService } from "./service";
