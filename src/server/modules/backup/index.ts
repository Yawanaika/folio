import "server-only";
import { getDb } from "@/server/db/client";
import { createBackupService } from "./service";

export function getBackupService() {
  return createBackupService(getDb());
}

export * from "./contracts";
export { createBackupService } from "./service";
export * from "./system-ops";
