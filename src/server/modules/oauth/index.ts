import "server-only";
import { getDb } from "@/server/db/client";
import { createOAuthService } from "./service";

export function getOAuthService() {
  return createOAuthService(getDb());
}

export * from "./contracts";
export * from "./providers";
export * from "./secrets";
export { createOAuthService, type OAuthCallbackOutcome } from "./service";
