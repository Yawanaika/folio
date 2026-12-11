import "server-only";
import { getDb } from "@/server/db/client";
import { createGamesService } from "./service";

export * from "./contracts";
export { createGamesService } from "./service";

export function getGamesService() {
  return createGamesService(getDb());
}
