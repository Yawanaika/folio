import "server-only";
import { getDb } from "@/server/db/client";
import { createMediaService } from "./service";

export function getMediaService() {
  return createMediaService(getDb());
}

export * from "./blur";
export * from "./contracts";
export { createMediaService, type MediaServiceDeps } from "./service";
