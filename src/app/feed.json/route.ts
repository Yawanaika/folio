import { getPublicSiteUrl } from "@/server/env";
import { renderMarkdown } from "@/server/markdown";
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

export async function GET() {
  const siteUrl = getPublicSiteUrl();
  const settings = getSettingsService().getPublic();
  const posts = getPostsService().listAllPublishedForFeeds(50);

  const items = await Promise.all(
    posts.map(async (item) => {
      const prefix = item.kind === "note" ? "/notes/" : "/posts/";
      const url = `${siteUrl}${prefix}${encodeURIComponent(item.slug)}`;
      const summary = item.summary || extractPlainExcerpt(item.content, 280);
      const html = absolutizeHtmlUrls(await renderMarkdown(item.content), siteUrl);
      return {
        id: url,
        url,
        title: item.title,
        summary,
        content_html: html,
        date_published: item.publishedAt ?? item.createdAt,
        date_modified: item.updatedAt,
        ...(item.cover ? { image: toAbsoluteSiteUrl(item.cover, siteUrl) } : {}),
        ...(item.tags.length > 0 ? { tags: item.tags.map((t) => t.name) } : {}),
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

  return Response.json(feed, {
    status: 200,
    headers: {
      "content-type": "application/feed+json; charset=utf-8",
      "cache-control": "public, max-age=600, stale-while-revalidate=3600",
    },
  });
}
