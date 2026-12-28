import crypto from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { getDbCache } from "@/server/cache/runtime-cache";
import { getDb } from "@/server/db/client";
import { post } from "@/server/db/schema";
import { getPublicSiteUrl } from "@/server/env";
import { redactBlurredUrlsInText } from "@/server/modules/media/blur";
import { getPostsService } from "@/server/modules/posts";
import { getSeriesService } from "@/server/modules/series";
import { getSettingsService } from "@/server/modules/settings";
import { extractPlainExcerpt } from "@/server/modules/settings/metadata";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const siteUrl = getPublicSiteUrl().replace(/\/+$/, "");
  const postsService = getPostsService();
  postsService.publishDueScheduledPosts();

  const cached = getDbCache(getDb()).getOrCompute(
    ["posts", "series", "taxonomy", "settings", "media"],
    `llms.txt:${siteUrl}`,
    () => {
      const db = getDb();
      const settings = getSettingsService().getPublic();
      const publicPosts = postsService.listAllPublishedForFeeds({ limit: 100 });
      const publicSeries = getSeriesService().listPublic();
      const publicPages = db
        .select({
          title: post.title,
          slug: post.slug,
          summary: post.summary,
          content: post.content,
        })
        .from(post)
        .where(
          and(
            eq(post.status, "published"),
            eq(post.visibility, "public"),
            eq(post.kind, "page"),
          ),
        )
        .orderBy(asc(post.slug))
        .all();

      const lines: string[] = [
        `# ${settings.title}`,
        "",
        `> ${settings.subtitle || "个人博客与数字花园"}`,
        "",
        "## 站点导航与订阅",
        `- [首页](${siteUrl}/): 站点概览与最新更新`,
        `- [长文列表](${siteUrl}/posts): 深度文章与专题写作`,
        `- [数字花园笔记](${siteUrl}/notes): 持续生长的知识卡片与双链笔记`,
        `- [专栏](${siteUrl}/series): 系列化阅读路线`,
        `- [此刻 / Now](${siteUrl}/now): 近期关注、在读、在看与在玩`,
        `- [RSS 2.0](${siteUrl}/rss.xml): 全站文章与笔记 RSS 订阅（支持 ?kind=memo&tag=&category=&series=）`,
        `- [JSON Feed](${siteUrl}/feed.json): 全站 JSON Feed 1.1`,
        `- [Sitemap](${siteUrl}/sitemap.xml): 站点地图`,
        "",
      ];

      if (publicPages.length > 0) {
        lines.push("## 独立页面");
        for (const p of publicPages) {
          const desc = redactBlurredUrlsInText(
            p.summary || extractPlainExcerpt(p.content, 120),
            db,
          );
          const mdUrl = `${siteUrl}/api/posts/${encodeURIComponent(p.slug)}?format=md`;
          lines.push(
            `- [${p.title}](${mdUrl}) ([HTML](${siteUrl}/${encodeURIComponent(p.slug)}))${desc ? `: ${desc}` : ""}`,
          );
        }
        lines.push("");
      }

      if (publicSeries.length > 0) {
        lines.push("## 专栏");
        for (const s of publicSeries) {
          lines.push(
            `- [${s.title}](${siteUrl}/series/${encodeURIComponent(s.slug)}) (${s.postCount} 篇)${s.description ? `: ${s.description}` : ""}`,
          );
        }
        lines.push("");
      }

      const articles = publicPosts.filter((p) => p.kind === "post");
      if (articles.length > 0) {
        lines.push("## 公开长文（纯 Markdown 入口）");
        for (const item of articles) {
          const desc = redactBlurredUrlsInText(
            item.summary || extractPlainExcerpt(item.content, 140),
            db,
          );
          const mdUrl = `${siteUrl}/api/posts/${encodeURIComponent(item.slug)}?format=md`;
          lines.push(
            `- [${item.title}](${mdUrl}) ([网页版](${siteUrl}/posts/${encodeURIComponent(item.slug)}))${desc ? `: ${desc}` : ""}`,
          );
        }
        lines.push("");
      }

      const notes = publicPosts.filter((p) => p.kind === "note");
      if (notes.length > 0) {
        lines.push("## 数字花园笔记（纯 Markdown 入口）");
        for (const item of notes) {
          const desc = redactBlurredUrlsInText(
            item.summary || extractPlainExcerpt(item.content, 140),
            db,
          );
          const mdUrl = `${siteUrl}/api/posts/${encodeURIComponent(item.slug)}?format=md`;
          lines.push(
            `- [${item.title}](${mdUrl}) ([网页版](${siteUrl}/notes/${encodeURIComponent(item.slug)}))${desc ? `: ${desc}` : ""}`,
          );
        }
        lines.push("");
      }

      // Ensure deterministic trailing newline
      const body = `${lines.join("\n").trimEnd()}\n`;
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
      "content-type": "text/plain; charset=utf-8",
      etag: cached.etag,
      "cache-control": "public, max-age=600, stale-while-revalidate=3600",
    },
  });
}
