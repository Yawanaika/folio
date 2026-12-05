import "server-only";
import { getDb } from "@/server/db/client";
import { createProjectsService } from "./service";

export * from "./contracts";
export { createProjectsService };

export function getProjectsService() {
  return createProjectsService(getDb());
}
