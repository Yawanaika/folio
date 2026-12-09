import "server-only";
import { getDb } from "@/server/db/client";
import { createImagebedService } from "./service";

export function getImagebedService() {
  return createImagebedService(getDb());
}

export * from "./client";
export * from "./contracts";
export * from "./public-url";
export * from "./secrets";
export { createImagebedService } from "./service";
