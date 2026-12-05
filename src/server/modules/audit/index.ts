import "server-only";
import { getDb } from "@/server/db/client";
import { createAuditService } from "./service";

export function getAuditService() {
  return createAuditService(getDb());
}

export * from "./contracts";
export { createAuditService } from "./service";
