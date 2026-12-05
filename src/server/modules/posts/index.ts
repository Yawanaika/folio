import "server-only";
import { getDb } from "@/server/db/client";
import { createPostsService } from "./service";

export function getPostsService() {
  return createPostsService(getDb());
}

export * from "./contracts";
export { createPostsService } from "./service";
