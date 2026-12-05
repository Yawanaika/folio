import "server-only";
import { getDb } from "@/server/db/client";
import { createMusicService } from "./service";

export function getMusicService() {
  return createMusicService(getDb());
}

export * from "./contracts";
export { createMusicService } from "./service";
