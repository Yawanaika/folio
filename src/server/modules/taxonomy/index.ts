import "server-only";
import { getDb } from "@/server/db/client";
import { createTaxonomyService } from "./service";

export function getTaxonomyService() {
  return createTaxonomyService(getDb());
}

export * from "./contracts";
export { createTaxonomyService } from "./service";
