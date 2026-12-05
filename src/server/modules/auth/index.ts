import "server-only";
import { getDb } from "@/server/db/client";
import { createAuthService } from "./service";

export function getAuthService() {
  return createAuthService(getDb());
}

export * from "./contracts";
export { createAuthService } from "./service";
