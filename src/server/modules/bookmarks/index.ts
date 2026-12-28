import "server-only";
import { getDb } from "@/server/db/client";
import { createBookmarksService } from "./service";

export function getBookmarksService() {
  return createBookmarksService(getDb());
}

export * from "./contracts";
export * from "./dead-links";
export {
  decodeHtmlBuffer,
  decodeHtmlEntities,
  extractBookmarkMetadataFromHtml,
  fallbackTitleFromUrl,
  fetchBookmarkMetadata,
  resolveBookmarkCreateInput,
  resolveBookmarkUpdateInput,
} from "./metadata";
export { createBookmarksService } from "./service";
