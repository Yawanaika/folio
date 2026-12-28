import type { MetadataRoute } from "next";
import { getDbCache } from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db/client";
import { getPublicSiteUrl } from "@/server/env";
import { getAlbumsService } from "@/server/modules/albums";
import { getPostsService } from "@/server/modules/posts";
import { getSeriesService } from "@/server/modules/series";
import { getTaxonomyService } from "@/server/modules/taxonomy";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getPublicSiteUrl();
  const baseEntries: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, changeFrequency: "daily", priority: 1 },
    { url: `${siteUrl}/posts`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/notes`, changeFrequency: "daily", priority: 0.85 },
    { url: `${siteUrl}/series`, changeFrequency: "weekly", priority: 0.75 },
    { url: `${siteUrl}/books`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/graph`, changeFrequency: "weekly", priority: 0.65 },
    { url: `${siteUrl}/projects`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/memos`, changeFrequency: "daily", priority: 0.8 },
    { url: `${siteUrl}/bookmarks`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/photos`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/music`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${siteUrl}/games`, changeFrequency: "daily", priority: 0.7 },
    { url: `${siteUrl}/anime`, changeFrequency: "daily", priority: 0.7 },
    { url: `${siteUrl}/now`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/guestbook`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${siteUrl}/friends`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/archive`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/about`, changeFrequency: "monthly", priority: 0.6 },
  ];

  try {
    const postsService = getPostsService();
    postsService.publishDueScheduledPosts();
    return getDbCache(getDb()).getOrCompute(
      ["posts", "taxonomy", "series", "albums"],
      `sitemap:${siteUrl}`,
      () => {
        const posts = postsService.listAllPublishedForSitemap();
        const postEntries: MetadataRoute.Sitemap = posts.map((item) => ({
          url: `${siteUrl}${item.kind === "note" ? "/notes/" : "/posts/"}${encodeURIComponent(item.slug)}`,
          lastModified: new Date(item.updatedAt),
          changeFrequency: "weekly",
          priority: item.kind === "post" ? 0.8 : 0.7,
        }));

        const seriesEntries: MetadataRoute.Sitemap = getSeriesService()
          .listPublic()
          .map((item) => ({
            url: `${siteUrl}/series/${encodeURIComponent(item.slug)}`,
            lastModified: new Date(item.updatedAt),
            changeFrequency: "weekly",
            priority: 0.7,
          }));

        const reservedSlugs = new Set([
          "about",
          "admin",
          "anime",
          "api",
          "archive",
          "bookmarks",
          "books",
          "categories",
          "friends",
          "games",
          "go",
          "graph",
          "guestbook",
          "m",
          "memos",
          "music",
          "notes",
          "now",
          "photos",
          "posts",
          "projects",
          "search",
          "series",
          "tags",
        ]);
        const standalonePages = postsService.listPublishedPages(100);
        const pageEntries: MetadataRoute.Sitemap = standalonePages
          .filter((item) => !reservedSlugs.has(item.slug))
          .map((item) => ({
            url: `${siteUrl}/${encodeURIComponent(item.slug)}`,
            lastModified: new Date(item.updatedAt),
            changeFrequency: "monthly",
            priority: 0.6,
          }));

        const categories = getTaxonomyService().listCategories();
        const categoryEntries: MetadataRoute.Sitemap = categories
          .filter((c) => c.postCount > 0)
          .map((c) => ({
            url: `${siteUrl}/categories/${encodeURIComponent(c.slug)}`,
            changeFrequency: "weekly",
            priority: 0.5,
          }));

        const tags = getTaxonomyService().listTags();
        const tagEntries: MetadataRoute.Sitemap = tags
          .filter((t) => t.postCount > 0)
          .map((t) => ({
            url: `${siteUrl}/tags/${encodeURIComponent(t.slug)}`,
            changeFrequency: "weekly",
            priority: 0.5,
          }));

        const albumEntries: MetadataRoute.Sitemap = getAlbumsService()
          .listPublicAlbums()
          .filter((a) => !a.locked && (a.visibility ?? "public") === "public")
          .map((item) => ({
            url: `${siteUrl}/photos/${encodeURIComponent(item.slug)}`,
            lastModified: new Date(item.updatedAt),
            changeFrequency: "weekly",
            priority: 0.65,
          }));

        return [
          ...baseEntries,
          ...pageEntries,
          ...seriesEntries,
          ...albumEntries,
          ...postEntries,
          ...categoryEntries,
          ...tagEntries,
        ];
      },
    );
  } catch {
    return baseEntries;
  }
}
