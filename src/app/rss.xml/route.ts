import { getPublicSiteUrl } from "@/server/env";
import { getPostsService } from "@/server/modules/posts";
import { getSettingsService } from "@/server/modules/settings";
import { extractPlainExcerpt } from "@/server/modules/settings/metadata";

export const dynamic = "force-dynamic";

function escapeXml(value: string): string {
  // Strip illegal XML 1.0 control characters before escaping entities.
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function GET() {
  const siteUrl = getPublicSiteUrl();
  const settings = getSettingsService().getPublic();
  const posts = getPostsService().listAllPublishedForFeeds(50);

  const itemsXml = posts
    .map((item) => {
      const prefix = item.kind === "note" ? "/notes/" : "/posts/";
      const link = `${siteUrl}${prefix}${encodeURIComponent(item.slug)}`;
      const pubDate = new Date(
        item.publishedAt ?? item.createdAt,
      ).toUTCString();
      const description =
        item.summary || extractPlainExcerpt(item.content, 280);
      const categoriesXml = item.tags
        .map((t) => `<category>${escapeXml(t.name)}</category>`)
        .join("");

      return [
        "  <item>",
        `    <title>${escapeXml(item.title)}</title>`,
        `    <link>${escapeXml(link)}</link>`,
        `    <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        `    <pubDate>${pubDate}</pubDate>`,
        `    <description>${escapeXml(description)}</description>`,
        categoriesXml ? `    ${categoriesXml}` : "",
        "  </item>",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "<channel>",
    `  <title>${escapeXml(settings.title)}</title>`,
    `  <link>${escapeXml(siteUrl)}</link>`,
    `  <description>${escapeXml(settings.subtitle)}</description>`,
    `  <language>${escapeXml(settings.language)}</language>`,
    `  <atom:link href="${escapeXml(`${siteUrl}/rss.xml`)}" rel="self" type="application/rss+xml" />`,
    itemsXml,
    "</channel>",
    "</rss>",
    "",
  ].join("\n");

  return new Response(xml, {
    status: 200,
    headers: {
      "content-type": "application/rss+xml; charset=utf-8",
      "cache-control": "public, max-age=600, stale-while-revalidate=3600",
    },
  });
}
