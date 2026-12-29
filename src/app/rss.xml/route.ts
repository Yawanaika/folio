import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { getDbCache } from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db/client";
import { post } from "@/server/db/schema";
import { getPublicSiteUrl } from "@/server/env";
import { renderMarkdownCached } from "@/server/markdown";
import { redactBlurredUrlsInText } from "@/server/modules/media/blur";
import { getMemosService } from "@/server/modules/memos";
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

function wrapCdata(html: string): string {
  // Escape ]]> inside CDATA safely
  const safe = html
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/]]>/g, "]]]]><![CDATA[>");
  return `<![CDATA[${safe}]]>`;
}

function absolutizeHtmlMediaUrls(html: string, siteUrl: string): string {
  const base = siteUrl.replace(/\/+$/, "");
  return html.replace(
    /\b(src|href)="(\/[^"]*)"/g,
    (_m, attr: string, rel: string) => `${attr}="${base}${rel}"`,
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawKind = url.searchParams.get("kind");
  const kindFilter =
    rawKind === "post" || rawKind === "note" || rawKind === "memo"
      ? rawKind
      : "all";
  const tagFilter = (url.searchParams.get("tag") ?? "").trim().slice(0, 80);
  const categoryFilter = (url.searchParams.get("category") ?? "")
    .trim()
    .slice(0, 80);
  const seriesFilter = (url.searchParams.get("series") ?? "")
    .trim()
    .slice(0, 120);
  const includeFull = url.searchParams.get("full") !== "0";
  const siteUrl = getPublicSiteUrl();

  const postsService = getPostsService();
  if (kindFilter !== "memo") {
    postsService.publishDueScheduledPosts();
  }

  const domains =
    kindFilter === "memo"
      ? (["memos", "settings", "media"] as const)
      : (["posts", "taxonomy", "series", "settings", "media"] as const);
  const cacheKey = `rss:${kindFilter}:${tagFilter.toLowerCase()}:${categoryFilter.toLowerCase()}:${seriesFilter.toLowerCase()}:${includeFull ? 1 : 0}:${siteUrl}`;

  const cached = await getDbCache(getDb()).getOrComputeAsync(
    domains,
    cacheKey,
    async () => {
      const settings = getSettingsService().getPublic();
      let itemsXml = "";

      if (kindFilter === "memo") {
        const memos = getMemosService().listPublicForFeeds(
          50,
          tagFilter || undefined,
        );
        const db = getDb();
        itemsXml = (
          await Promise.all(
            memos.map(async (memo) => {
              const link = `${siteUrl}/memos/${memo.id}`;
              const pubDate = new Date(memo.createdAt).toUTCString();
              const safeMemoContent = redactBlurredUrlsInText(memo.content, db);
              const excerpt = extractPlainExcerpt(safeMemoContent, 240);
              const title = excerpt.slice(0, 60) || `碎碎念 #${memo.id}`;
              const rendered = includeFull
                ? absolutizeHtmlMediaUrls(
                    await renderMarkdownCached(
                      `rss-memo:${memo.id}:${memo.updatedAt}`,
                      safeMemoContent,
                    ),
                    siteUrl,
                  )
                : "";
              const categoriesXml = memo.tags
                .split(/[,，\s]+/)
                .map((t) => t.replace(/^#/, "").trim())
                .filter(Boolean)
                .map((t) => `<category>${escapeXml(t)}</category>`)
                .join("");

              return [
                "  <item>",
                `    <title>${escapeXml(title)}</title>`,
                `    <link>${escapeXml(link)}</link>`,
                `    <guid isPermaLink="true">${escapeXml(link)}</guid>`,
                `    <pubDate>${pubDate}</pubDate>`,
                `    <description>${escapeXml(excerpt)}</description>`,
                rendered
                  ? `    <content:encoded>${wrapCdata(rendered)}</content:encoded>`
                  : "",
                categoriesXml ? `    ${categoriesXml}` : "",
                "  </item>",
              ]
                .filter(Boolean)
                .join("\n");
            }),
          )
        ).join("\n");
      } else {
        const posts = postsService.listAllPublishedForFeeds({
          limit: 50,
          ...(kindFilter === "post" || kindFilter === "note"
            ? { kind: kindFilter }
            : {}),
          ...(tagFilter ? { tag: tagFilter } : {}),
          ...(categoryFilter ? { category: categoryFilter } : {}),
          ...(seriesFilter ? { series: seriesFilter } : {}),
        });

        const db = getDb();
        const slugKindMap = new Map(
          db
            .select({ slug: post.slug, kind: post.kind })
            .from(post)
            .where(eq(post.status, "published"))
            .all()
            .map((r) => [r.slug.toLowerCase(), r.kind]),
        );
        const resolveFeedWikiLink = (targetSlug: string) => {
          const k = slugKindMap.get(targetSlug.toLowerCase());
          return k === "note"
            ? `/notes/${targetSlug}`
            : k === "page"
              ? `/${targetSlug}`
              : `/posts/${targetSlug}`;
        };

        itemsXml = (
          await Promise.all(
            posts.map(async (item) => {
              const prefix = item.kind === "note" ? "/notes/" : "/posts/";
              const link = `${siteUrl}${prefix}${encodeURIComponent(item.slug)}`;
              const pubDate = new Date(
                item.publishedAt ?? item.createdAt,
              ).toUTCString();
              const safeContent = redactBlurredUrlsInText(item.content, db);
              const description =
                item.summary || extractPlainExcerpt(safeContent, 280);
              const rendered = includeFull
                ? absolutizeHtmlMediaUrls(
                    await renderMarkdownCached(
                      `feed-post:${item.id}:${item.updatedAt}:${slugKindMap.size}`,
                      safeContent,
                      resolveFeedWikiLink,
                    ),
                    siteUrl,
                  )
                : "";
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
                rendered
                  ? `    <content:encoded>${wrapCdata(rendered)}</content:encoded>`
                  : "",
                categoriesXml ? `    ${categoriesXml}` : "",
                "  </item>",
              ]
                .filter(Boolean)
                .join("\n");
            }),
          )
        ).join("\n");
      }

      const selfParams = new URLSearchParams();
      if (kindFilter !== "all") selfParams.set("kind", kindFilter);
      if (tagFilter) selfParams.set("tag", tagFilter);
      if (categoryFilter && kindFilter !== "memo")
        selfParams.set("category", categoryFilter);
      if (seriesFilter && kindFilter !== "memo")
        selfParams.set("series", seriesFilter);
      if (!includeFull) selfParams.set("full", "0");
      const selfQs = selfParams.toString();
      const selfHref = selfQs
        ? `${siteUrl}/rss.xml?${selfQs}`
        : `${siteUrl}/rss.xml`;

      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">',
        "<channel>",
        `  <title>${escapeXml(settings.title)}</title>`,
        `  <link>${escapeXml(siteUrl)}</link>`,
        `  <description>${escapeXml(settings.subtitle)}</description>`,
        `  <language>${escapeXml(settings.language)}</language>`,
        `  <atom:link href="${escapeXml(selfHref)}" rel="self" type="application/rss+xml" />`,
        itemsXml,
        "</channel>",
        "</rss>",
        "",
      ].join("\n");

      const etag = `W/"${crypto.createHash("sha1").update(xml).digest("hex").slice(0, 16)}"`;
      return { xml, etag };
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

  return new Response(cached.xml, {
    status: 200,
    headers: {
      "content-type": "application/rss+xml; charset=utf-8",
      etag: cached.etag,
      "cache-control": "public, max-age=600, stale-while-revalidate=3600",
    },
  });
}
