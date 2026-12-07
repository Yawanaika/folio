import "server-only";
import { getDb } from "@/server/db/client";
import { createMemosService } from "./service";

export function getMemosService() {
  return createMemosService(getDb());
}

export * from "./contracts";
export { createMemosService } from "./service";
