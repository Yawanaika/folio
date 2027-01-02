import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { normalizeRouteSlugParam } from "@/lib/route-slug";
import {
  getServerContentAccessContext,
  hasContentAccess,
} from "@/server/auth/content-unlock";
import { getDb } from "@/server/db/client";
import { getPublicSiteUrl } from "@/server/env";
import { getRequestPublicPostBySlug } from "@/server/loaders";
import { renderMarkdownWithTocCached } from "@/server/markdown";
import { getBooksService } from "@/server/modules/books";
import { getCommentsService } from "@/server/modules/comments";
import { redactBlurredUrlsInText } from "@/server/modules/media/blur";
import {
  getPostsService,
  getPublicKnowledgeGraphFromDefaultDb,
  postSlugSchema,
} from "@/server/modules/posts";
import { getSeriesService } from "@/server/modules/series";
import {
  buildPageMetadata,
  extractPlainExcerpt,
  loadSafePublicSettings,
  toAbsoluteSiteUrl,
} from "@/server/modules/settings";
import { ArticleReader } from "../../_components/ArticleReader";
import { ContentLockGate } from "../../_components/ContentLockGate";
import { JsonLd } from "../../_components/JsonLd";
import { postHref } from "../../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
  const post = postSlugSchema.safeParse(slug).success
    ? getRequestPublicPostBySlug(slug)
    : null;
  if (!post || post.kind === "page") {
    return buildPageMetadata({
      title: "未找到文章",
      path: `/posts/${encodeURIComponent(slug)}`,
      robots: { index: false, follow: false },
    });
  }
  const settings = loadSafePublicSettings();
  const canonicalPrefix = post.kind === "note" ? "/notes/" : "/posts/";
  const isRestricted = post.visibility && post.visibility !== "public";
  const db = getDb();
  const safeDescription = isRestricted
    ? "此篇内容已设置访问权限"
    : redactBlurredUrlsInText(post.summary, db) ||
      extractPlainExcerpt(redactBlurredUrlsInText(post.content, db));
  return buildPageMetadata({
    title: post.title,
    description: safeDescription,
    path: `${canonicalPrefix}${encodeURIComponent(post.slug)}`,
    image: isRestricted ? undefined : post.cover,
    imageAlt: post.title,
    type: "article",
    robots: isRestricted ? { index: false, follow: false } : undefined,
    article: {
      publishedTime: post.publishedAt ?? post.createdAt,
      modifiedTime: post.updatedAt,
      authors: settings.author ? [settings.author] : undefined,
      tags: isRestricted ? undefined : post.tags.map((t) => t.name),
      section: post.category?.name,
    },
  });
}

export default async function PostDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
  if (!postSlugSchema.safeParse(slug).success) {
    notFound();
  }
  const post = getRequestPublicPostBySlug(slug);
  if (!post || post.kind === "page") {
    notFound();
  }
  if (post.kind === "note") {
    permanentRedirect(`/notes/${encodeURIComponent(post.slug)}`);
  }

  const accessMeta = getPostsService().getAccessMetaById(post.id);
  const accessCtx = await getServerContentAccessContext();
  const allowed = hasContentAccess({
    targetType: "post",
    id: post.id,
    visibility: accessMeta?.visibility ?? post.visibility,
    accessPasswordHash: accessMeta?.accessPasswordHash,
    context: accessCtx,
  });

  if (!allowed) {
    return (
      <article className="sheet-enter standalone-page">
        <header className="article-header">
          <div className="article-kicker">
            <span className="article-kicker-kind">ESSAY</span>
          </div>
          <h1 className="article-title">{post.title}</h1>
        </header>
        <ContentLockGate
          key={post.id}
          targetType="post"
          targetId={post.id}
          visibility={accessMeta?.visibility ?? "password"}
          hint={accessMeta?.accessHint || post.accessHint}
        />
      </article>
    );
  }

  const linkKinds = new Map(post.outboundLinks.map((l) => [l.slug, l.kind]));
  const linkKey = post.outboundLinks.map((l) => `${l.slug}:${l.kind}`).join(",");
  const { html, toc } = await renderMarkdownWithTocCached(
    `post:${post.id}:${post.updatedAt}:${linkKey}`,
    post.content,
    (targetSlug) => postHref(linkKinds.get(targetSlug) ?? "post", targetSlug),
  );
  const initialComments = getCommentsService().listPublic("post", post.id);
  const localGraph = getPublicKnowledgeGraphFromDefaultDb(post.slug);
  const seriesContext = getSeriesService().getPostSeriesContext(
    post.series?.id,
    post.id,
  );
  const relatedBooks = getBooksService().listPublicByNoteSlug(post.slug);

  const settings = loadSafePublicSettings();
  const siteUrl = getPublicSiteUrl();
  const pageUrl = `${siteUrl}/posts/${encodeURIComponent(post.slug)}`;
  const db = getDb();
  const safeJsonLdDescription =
    redactBlurredUrlsInText(post.summary, db) ||
    extractPlainExcerpt(redactBlurredUrlsInText(post.content, db));
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        headline: post.title,
        description: safeJsonLdDescription,
        url: pageUrl,
        datePublished: post.publishedAt ?? post.createdAt,
        dateModified: post.updatedAt,
        wordCount: post.wordCount,
        inLanguage: settings.language || "zh-CN",
        author: {
          "@type": "Person",
          name: settings.author || settings.title,
          url: siteUrl,
        },
        ...(post.cover
          ? { image: toAbsoluteSiteUrl(post.cover, siteUrl) }
          : {}),
        ...(post.tags.length > 0
          ? { keywords: post.tags.map((t) => t.name).join(", ") }
          : {}),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "首页", item: siteUrl },
          {
            "@type": "ListItem",
            position: 2,
            name: "文章",
            item: `${siteUrl}/posts`,
          },
          { "@type": "ListItem", position: 3, name: post.title, item: pageUrl },
        ],
      },
    ],
  };

  return (
    <>
      <JsonLd data={jsonLd} />
      <ArticleReader
        post={post}
        html={html}
        toc={toc}
        initialComments={initialComments}
        localGraph={localGraph}
        seriesContext={seriesContext}
        relatedBooks={relatedBooks}
      />
    </>
  );
}
