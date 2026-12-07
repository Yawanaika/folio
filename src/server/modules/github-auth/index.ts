import "server-only";
import { getDb } from "@/server/db/client";
import { createGithubAuthService } from "./service";

export function getGithubAuthService() {
  return createGithubAuthService(getDb());
}

export * from "./contracts";
export { createGithubAuthService } from "./service";
