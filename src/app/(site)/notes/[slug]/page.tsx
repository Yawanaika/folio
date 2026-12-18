import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { renderMarkdownWithToc } from "@/server/markdown";
import { getPostsService, postSlugSchema } from "@/server/modules/posts";
import {
  buildPageMetadata,
  extractPlainExcerpt,
  loadSafePublicSettings,
} from "@/server/modules/settings";
import { ArticleReader } from "../../_components/ArticleReader";
import { postHref } from "../../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const note = postSlugSchema.safeParse(slug).success
    ? getPostsService().getPublicBySlug(slug)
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
  const note = getPostsService().getPublicBySlug(slug);
  if (!note || note.kind !== "note") {
    notFound();
  }

  const linkKinds = new Map(note.outboundLinks.map((l) => [l.slug, l.kind]));
  const { html, toc } = await renderMarkdownWithToc(
    note.content,
    (targetSlug) => postHref(linkKinds.get(targetSlug) ?? "post", targetSlug),
  );

  return <ArticleReader post={note} html={html} toc={toc} />;
}
