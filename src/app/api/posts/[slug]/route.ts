import { normalizeRouteSlugParam } from "@/lib/route-slug";
import {
  getRequestContentAccessContext,
  hasContentAccess,
} from "@/server/auth/content-unlock";
import { getDb } from "@/server/db/client";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { renderMarkdownWithTocCached } from "@/server/markdown";
import { redactBlurredUrlsInText } from "@/server/modules/media/blur";
import { serializeMarkdownWithFrontmatter } from "@/server/modules/portability/frontmatter";
import { getPostsService } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  return handle(
    async () => {
      const { slug: rawSlug } = await context.params;
      const slug = normalizeRouteSlugParam(rawSlug);
      const posts = getPostsService();
      const post = posts.getPublicBySlug(slug);
      if (!post) throw errors.notFound("文章不存在");

      const accessMeta = posts.getAccessMetaById(post.id);
      const accessCtx = await getRequestContentAccessContext(request);
      const visibility = accessMeta?.visibility ?? post.visibility;
      const isRestricted = visibility !== "public";
      const allowed = hasContentAccess({
        targetType: "post",
        id: post.id,
        visibility,
        accessPasswordHash: accessMeta?.accessPasswordHash,
        context: accessCtx,
      });

      const url = new URL(request.url);
      const formatParam = (url.searchParams.get("format") ?? "").toLowerCase();
      const acceptHeader = request.headers.get("accept") ?? "";
      const wantsMarkdown =
        formatParam === "md" ||
        formatParam === "markdown" ||
        (acceptHeader.includes("text/markdown") &&
          !acceptHeader.includes("application/json"));

      if (!allowed) {
        if (wantsMarkdown) {
          return new Response("此内容受访问权限保护，无法以纯文本导出。\n", {
            status: 403,
            headers: {
              "Content-Type": "text/plain; charset=utf-8",
              "Cache-Control": "private, no-store",
              Vary: "Cookie, Accept",
            },
          });
        }
        return Response.json(
          {
            ...post,
            cover: "",
            summary: "",
            content: "",
            html: "",
            toc: [],
            tags: [],
            wordCount: 0,
            readingTime: 0,
            outboundLinks: [],
            backlinks: [],
            related: [],
            prev: null,
            next: null,
            locked: true,
          },
          {
            headers: {
              "Cache-Control": "private, no-store",
              Vary: "Cookie",
            },
          },
        );
      }

      const safeContent = redactBlurredUrlsInText(post.content, getDb());
      if (wantsMarkdown) {
        const mdBody = serializeMarkdownWithFrontmatter(
          {
            title: post.title,
            slug: post.slug,
            kind: post.kind,
            status: post.status,
            maturity: post.maturity,
            summary: post.summary
              ? redactBlurredUrlsInText(post.summary, getDb())
              : undefined,
            category: post.category?.name,
            series: post.series?.slug,
            seriesOrder: post.seriesOrder || undefined,
            tags: post.tags.map((t) => t.name),
            publishedAt: post.publishedAt,
            updatedAt: post.updatedAt,
          },
          safeContent,
        );
        return new Response(mdBody, {
          status: 200,
          headers: {
            "Content-Type": "text/markdown; charset=utf-8",
            "Cache-Control": isRestricted
              ? "private, no-store"
              : "public, max-age=300, stale-while-revalidate=3600",
            Vary: isRestricted ? "Cookie, Accept" : "Accept",
          },
        });
      }

      const linkKindMap = new Map(
        post.outboundLinks.map((item) => [item.slug, item.kind]),
      );
      const linkKey = post.outboundLinks
        .map((item) => `${item.slug}:${item.kind}`)
        .join(",");
      const rendered = await renderMarkdownWithTocCached(
        `${post.kind}:${post.id}:${post.updatedAt}:${linkKey}`,
        post.content,
        (targetSlug) => {
          const targetKind = linkKindMap.get(targetSlug);
          return targetKind === "note"
            ? `/notes/${targetSlug}`
            : targetKind === "page"
              ? `/${targetSlug}`
              : `/posts/${targetSlug}`;
        },
      );

      const payload = {
        ...post,
        content: safeContent,
        html: rendered.html,
        toc: rendered.toc,
      };
      if (isRestricted) {
        return Response.json(payload, {
          headers: {
            "Cache-Control": "private, no-store",
            Vary: "Cookie",
          },
        });
      }
      return payload;
    },
    { request },
  );
}
