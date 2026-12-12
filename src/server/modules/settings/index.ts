import "server-only";
import { getDb } from "@/server/db/client";
import { createSettingsService } from "./service";

export function getSettingsService() {
  return createSettingsService(getDb());
}

export * from "./contracts";
export { createSettingsService } from "./service";
export {
  buildPageMetadata,
  buildRootMetadata,
  buildSiteLayoutMetadata,
  extractPlainExcerpt,
  loadSafePublicSettings,
  toAbsoluteSiteUrl,
  type PageMetadataOptions,
} from "./metadata";
