import "server-only";
import { getDb } from "@/server/db/client";
import { createFriendsService } from "./service";

export function getFriendsService() {
  return createFriendsService(getDb());
}

export * from "./contracts";
export { createFriendsService } from "./service";
