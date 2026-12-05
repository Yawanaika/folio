import "server-only";
import { getSqlite } from "@/server/db/client";
import { createSearchService } from "./service";

export function getSearchService() {
  return createSearchService(getSqlite());
}

export * from "./contracts";
export { createSearchService } from "./service";
