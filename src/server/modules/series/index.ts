import "server-only";
import { getDb } from "@/server/db/client";
import { createSeriesService } from "./service";

export function getSeriesService() {
  return createSeriesService(getDb());
}

export * from "./contracts";
export { createSeriesService } from "./service";
