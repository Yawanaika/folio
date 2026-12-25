import crypto from "node:crypto";
import { getDbCache } from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db/client";
import { getPublicSiteUrl } from "@/server/env";
import { renderMarkdownCached } from "@/server/markdown";
import { getPostsService } from "@/server/modules/posts";
import { getSettingsService } from "@/server/modules/settings";
import {
  extractPlainExcerpt,
  toAbsoluteSiteUrl,
} from "@/server/modules/settings/metadata";

export const dynamic = "force-dynamic";

function absolutizeHtmlUrls(html: string, siteUrl: string): string {
  const base = siteUrl.replace(/\/+$/, "");
  return html.replace(
    /\b(src|href)="(\/[^"]*)"/g,
    (_m, attr: string, rel: string) => `${attr}="${base}${rel}"`,
  );
}

export async function GET(request: Request) {
  const siteUrl = getPublicSiteUrl();
  const postsService = getPostsService();
  postsService.publishDueScheduledPosts();

  const cached = await getDbCache(getDb()).getOrComputeAsync(
    ["posts", "taxonomy", "settings", "media"],
    `feed.json:${siteUrl}`,
    async () => {
      const settings = getSettingsService().getPublic();
      const posts = postsService.listAllPublishedForFeeds(50);

      const items = await Promise.all(
        posts.map(async (item) => {
          const prefix = item.kind === "note" ? "/notes/" : "/posts/";
          const url = `${siteUrl}${prefix}${encodeURIComponent(item.slug)}`;
          const summary =
            item.summary || extractPlainExcerpt(item.content, 280);
          const html = absolutizeHtmlUrls(
            await renderMarkdownCached(
              `feed-post:${item.id}:${item.updatedAt}`,
              item.content,
            ),
            siteUrl,
          );
          return {
            id: url,
            url,
            title: item.title,
            summary,
            content_html: html,
            date_published: item.publishedAt ?? item.createdAt,
            date_modified: item.updatedAt,
            ...(item.cover
              ? { image: toAbsoluteSiteUrl(item.cover, siteUrl) }
              : {}),
            ...(item.tags.length > 0
              ? { tags: item.tags.map((t) => t.name) }
              : {}),
            ...(settings.author
              ? { authors: [{ name: settings.author, url: siteUrl }] }
              : {}),
          };
        }),
      );

      const feed = {
        version: "https://jsonfeed.org/version/1.1",
        title: settings.title,
        home_page_url: siteUrl,
        feed_url: `${siteUrl}/feed.json`,
        description: settings.subtitle,
        language: settings.language,
        ...(settings.favicon
          ? { favicon: toAbsoluteSiteUrl(settings.favicon, siteUrl) }
          : {}),
        ...(settings.author
          ? { authors: [{ name: settings.author, url: siteUrl }] }
          : {}),
        items,
      };

      const body = JSON.stringify(feed);
      const etag = `W/"${crypto.createHash("sha1").update(body).digest("hex").slice(0, 16)}"`;
      return { body, etag };
    },
  );

  if (request.headers.get("if-none-match") === cached.etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag: cached.etag,
        "cache-control": "public, max-age=600, stale-while-revalidate=3600",
      },
    });
  }

  return new Response(cached.body, {
    status: 200,
    headers: {
      "content-type": "application/feed+json; charset=utf-8",
      etag: cached.etag,
      "cache-control": "public, max-age=600, stale-while-revalidate=3600",
    },
  });
}
