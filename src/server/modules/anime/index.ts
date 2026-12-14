import "server-only";
import { getDb } from "@/server/db/client";
import { createAnimeService } from "./service";

export * from "./contracts";
export { createAnimeService } from "./service";

export function getAnimeService() {
  return createAnimeService(getDb());
}
