import "server-only";
import { cache } from "react";
import { getAdminSession } from "@/server/auth/guard";
import { getNowService } from "@/server/modules/now";
import { getPostsService } from "@/server/modules/posts";
import { loadSafePublicSettings } from "@/server/modules/settings";

/**
 * Request-scoped React.cache() loaders eliminate duplicate work across
 * `RootLayout.generateMetadata`, `SiteLayout.generateMetadata`, `SiteLayout`,
 * `Page.generateMetadata`, and `Page` within a single RSC render pass.
 */
export const getRequestPublicSettings = cache(() => loadSafePublicSettings());

export const getRequestPublicPostBySlug = cache((slug: string) =>
  getPostsService().getPublicBySlug(slug),
);

export const getRequestNowConfig = cache(() => getNowService().get());

export const getRequestAdminSession = cache(() => getAdminSession());
