import type { Metadata } from "next";
import { notFound } from "next/navigation";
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
  const note = postSlugSchema.safeParse(slug).success
    ? getRequestPublicPostBySlug(slug)
    : null;
  if (!note || note.kind !== "note") {
    return buildPageMetadata({
      title: "未找到笔记",
      path: `/notes/${encodeURIComponent(slug)}`,
      robots: { index: false, follow: false },
    });
  }
  const settings = loadSafePublicSettings();
  const isRestricted = note.visibility && note.visibility !== "public";
  const db = getDb();
  const safeDescription = isRestricted
    ? "此篇笔记已设置访问权限"
    : redactBlurredUrlsInText(note.summary, db) ||
      extractPlainExcerpt(redactBlurredUrlsInText(note.content, db));
  return buildPageMetadata({
    title: note.title,
    description: safeDescription,
    path: `/notes/${encodeURIComponent(note.slug)}`,
    image: isRestricted ? undefined : note.cover,
    imageAlt: note.title,
    type: "article",
    robots: isRestricted ? { index: false, follow: false } : undefined,
    article: {
      publishedTime: note.publishedAt ?? note.createdAt,
      modifiedTime: note.updatedAt,
      authors: settings.author ? [settings.author] : undefined,
      tags: isRestricted ? undefined : note.tags.map((t) => t.name),
      section: note.category?.name ?? "文章",
    },
  });
}

export default async function NoteDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
  if (!postSlugSchema.safeParse(slug).success) {
    notFound();
  }
  const note = getRequestPublicPostBySlug(slug);
  if (!note || note.kind !== "note") {
    notFound();
  }

  const accessMeta = getPostsService().getAccessMetaById(note.id);
  const accessCtx = await getServerContentAccessContext();
  const allowed = hasContentAccess({
    targetType: "post",
    id: note.id,
    visibility: accessMeta?.visibility ?? note.visibility,
    accessPasswordHash: accessMeta?.accessPasswordHash,
    context: accessCtx,
  });

  if (!allowed) {
    return (
      <article className="sheet-enter standalone-page">
        <header className="article-header">
          <div className="article-kicker">
            <span className="article-kicker-kind">NOTE</span>
          </div>
          <h1 className="article-title">{note.title}</h1>
        </header>
        <ContentLockGate
          key={note.id}
          targetType="post"
          targetId={note.id}
          visibility={accessMeta?.visibility ?? "password"}
          hint={accessMeta?.accessHint || note.accessHint}
        />
      </article>
    );
  }

  const linkKinds = new Map(note.outboundLinks.map((l) => [l.slug, l.kind]));
  const linkKey = note.outboundLinks.map((l) => `${l.slug}:${l.kind}`).join(",");
  const { html, toc } = await renderMarkdownWithTocCached(
    `note:${note.id}:${note.updatedAt}:${linkKey}`,
    note.content,
    (targetSlug) => postHref(linkKinds.get(targetSlug) ?? "post", targetSlug),
  );
  const initialComments = getCommentsService().listPublic("post", note.id);
  const localGraph = getPublicKnowledgeGraphFromDefaultDb(note.slug);
  const seriesContext = getSeriesService().getPostSeriesContext(
    note.series?.id,
    note.id,
  );
  const relatedBooks = getBooksService().listPublicByNoteSlug(note.slug);

  const settings = loadSafePublicSettings();
  const siteUrl = getPublicSiteUrl();
  const pageUrl = `${siteUrl}/notes/${encodeURIComponent(note.slug)}`;
  const db = getDb();
  const safeJsonLdDescription =
    redactBlurredUrlsInText(note.summary, db) ||
    extractPlainExcerpt(redactBlurredUrlsInText(note.content, db));
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        headline: note.title,
        description: safeJsonLdDescription,
        url: pageUrl,
        datePublished: note.publishedAt ?? note.createdAt,
        dateModified: note.updatedAt,
        wordCount: note.wordCount,
        inLanguage: settings.language || "zh-CN",
        author: {
          "@type": "Person",
          name: settings.author || settings.title,
          url: siteUrl,
        },
        ...(note.cover
          ? { image: toAbsoluteSiteUrl(note.cover, siteUrl) }
          : {}),
        ...(note.tags.length > 0
          ? { keywords: note.tags.map((t) => t.name).join(", ") }
          : {}),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "首页", item: siteUrl },
          {
            "@type": "ListItem",
            position: 2,
            name: "笔记",
            item: `${siteUrl}/notes`,
          },
          { "@type": "ListItem", position: 3, name: note.title, item: pageUrl },
        ],
      },
    ],
  };

  return (
    <>
      <JsonLd data={jsonLd} />
      <ArticleReader
        post={note}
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
