import "server-only";
import { getDb } from "@/server/db/client";
import { createReactionsService } from "./service";

export function getReactionsService() {
  return createReactionsService(getDb());
}

export * from "./contracts";
export {
  createReactionsService,
  detectDeviceType,
  extractReferrerHost,
} from "./service";
