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

  const siteUrl = getPublicSiteUrl();
  const postsService = getPostsService();
  if (kindFilter !== "memo") {
    postsService.publishDueScheduledPosts();
  }

  const domains =
    kindFilter === "memo"
      ? (["memos", "settings", "media"] as const)
      : (["posts", "taxonomy", "series", "settings", "media"] as const);
  const cacheKey = `feed.json:${kindFilter}:${tagFilter.toLowerCase()}:${categoryFilter.toLowerCase()}:${seriesFilter.toLowerCase()}:${siteUrl}`;

  const cached = await getDbCache(getDb()).getOrComputeAsync(
    domains,
    cacheKey,
    async () => {
      const settings = getSettingsService().getPublic();
      const authorList = settings.author
        ? [{ name: settings.author, url: siteUrl }]
        : undefined;

      const db = getDb();
      const slugKindMap =
        kindFilter === "memo"
          ? null
          : new Map(
              db
                .select({ slug: post.slug, kind: post.kind })
                .from(post)
                .where(eq(post.status, "published"))
                .all()
                .map((r) => [r.slug.toLowerCase(), r.kind]),
            );
      const resolveFeedWikiLink = (targetSlug: string) => {
        const k = slugKindMap?.get(targetSlug.toLowerCase());
        return k === "note"
          ? `/notes/${targetSlug}`
          : k === "page"
            ? `/${targetSlug}`
            : `/posts/${targetSlug}`;
      };

      const items =
        kindFilter === "memo"
          ? await Promise.all(
              getMemosService()
                .listPublicForFeeds(50, tagFilter || undefined)
                .map(async (memoItem) => {
                  const link = `${siteUrl}/memos/${memoItem.id}`;
                  const safeMemoContent = redactBlurredUrlsInText(
                    memoItem.content,
                    db,
                  );
                  const summary = extractPlainExcerpt(safeMemoContent, 240);
                  const title = summary.slice(0, 60) || `碎碎念 #${memoItem.id}`;
                  const html = absolutizeHtmlUrls(
                    await renderMarkdownCached(
                      `rss-memo:${memoItem.id}:${memoItem.updatedAt}`,
                      safeMemoContent,
                    ),
                    siteUrl,
                  );
                  return {
                    id: link,
                    url: link,
                    title,
                    summary,
                    content_html: html,
                    date_published: memoItem.createdAt,
                    date_modified: memoItem.updatedAt,
                    ...(memoItem.tagList.length > 0
                      ? { tags: memoItem.tagList }
                      : {}),
                    ...(authorList ? { authors: authorList } : {}),
                  };
                }),
            )
          : await Promise.all(
              postsService
                .listAllPublishedForFeeds({
                  limit: 50,
                  ...(kindFilter === "post" || kindFilter === "note"
                    ? { kind: kindFilter }
                    : {}),
                  ...(tagFilter ? { tag: tagFilter } : {}),
                  ...(categoryFilter ? { category: categoryFilter } : {}),
                  ...(seriesFilter ? { series: seriesFilter } : {}),
                })
                .map(async (item) => {
                  const prefix = item.kind === "note" ? "/notes/" : "/posts/";
                  const itemUrl = `${siteUrl}${prefix}${encodeURIComponent(item.slug)}`;
                  const safeContent = redactBlurredUrlsInText(item.content, db);
                  const summary =
                    item.summary || extractPlainExcerpt(safeContent, 280);
                  const html = absolutizeHtmlUrls(
                    await renderMarkdownCached(
                      `feed-post:${item.id}:${item.updatedAt}:${slugKindMap?.size ?? 0}`,
                      safeContent,
                      resolveFeedWikiLink,
                    ),
                    siteUrl,
                  );
                  return {
                    id: itemUrl,
                    url: itemUrl,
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
                    ...(authorList ? { authors: authorList } : {}),
                  };
                }),
            );

      const feedParams = new URLSearchParams();
      if (kindFilter !== "all") feedParams.set("kind", kindFilter);
      if (tagFilter) feedParams.set("tag", tagFilter);
      if (categoryFilter && kindFilter !== "memo")
        feedParams.set("category", categoryFilter);
      if (seriesFilter && kindFilter !== "memo")
        feedParams.set("series", seriesFilter);
      const feedQs = feedParams.toString();

      const feed = {
        version: "https://jsonfeed.org/version/1.1",
        title: settings.title,
        home_page_url: siteUrl,
        feed_url: feedQs
          ? `${siteUrl}/feed.json?${feedQs}`
          : `${siteUrl}/feed.json`,
        description: settings.subtitle,
        language: settings.language,
        ...(settings.favicon
          ? { favicon: toAbsoluteSiteUrl(settings.favicon, siteUrl) }
          : {}),
        ...(authorList ? { authors: authorList } : {}),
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
