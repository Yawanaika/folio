import "server-only";
import { getDb } from "@/server/db/client";
import { createPortabilityService } from "./service";

export function getPortabilityService() {
  return createPortabilityService(getDb());
}

export * from "./contracts";
export { createPortabilityService } from "./service";
export {
  parseMarkdownWithFrontmatter,
  serializeMarkdownWithFrontmatter,
} from "./frontmatter";
export { createTarGzBuffer } from "./tar";
