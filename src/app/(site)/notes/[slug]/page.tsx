import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicSiteUrl } from "@/server/env";
import { getRequestPublicPostBySlug } from "@/server/loaders";
import { renderMarkdownWithTocCached } from "@/server/markdown";
import { getCommentsService } from "@/server/modules/comments";
import { postSlugSchema } from "@/server/modules/posts";
import {
  buildPageMetadata,
  extractPlainExcerpt,
  loadSafePublicSettings,
  toAbsoluteSiteUrl,
} from "@/server/modules/settings";
import { ArticleReader } from "../../_components/ArticleReader";
import { JsonLd } from "../../_components/JsonLd";
import { postHref } from "../../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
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
  return buildPageMetadata({
    title: note.title,
    description: note.summary || extractPlainExcerpt(note.content),
    path: `/notes/${encodeURIComponent(note.slug)}`,
    image: note.cover,
    imageAlt: note.title,
    type: "article",
    article: {
      publishedTime: note.publishedAt ?? note.createdAt,
      modifiedTime: note.updatedAt,
      authors: settings.author ? [settings.author] : undefined,
      tags: note.tags.map((t) => t.name),
      section: note.category?.name ?? "文章",
    },
  });
}

export default async function NoteDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!postSlugSchema.safeParse(slug).success) {
    notFound();
  }
  const note = getRequestPublicPostBySlug(slug);
  if (!note || note.kind !== "note") {
    notFound();
  }

  const linkKinds = new Map(note.outboundLinks.map((l) => [l.slug, l.kind]));
  const linkKey = note.outboundLinks.map((l) => `${l.slug}:${l.kind}`).join(",");
  const { html, toc } = await renderMarkdownWithTocCached(
    `note:${note.id}:${note.updatedAt}:${linkKey}`,
    note.content,
    (targetSlug) => postHref(linkKinds.get(targetSlug) ?? "post", targetSlug),
  );
  const initialComments = getCommentsService().listPublic("post", note.id);

  const settings = loadSafePublicSettings();
  const siteUrl = getPublicSiteUrl();
  const pageUrl = `${siteUrl}/notes/${encodeURIComponent(note.slug)}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        headline: note.title,
        description: note.summary || extractPlainExcerpt(note.content),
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
      />
    </>
  );
}
