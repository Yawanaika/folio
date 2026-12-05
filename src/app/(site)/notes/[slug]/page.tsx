import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { renderMarkdownWithToc } from "@/server/markdown";
import { getPostsService } from "@/server/modules/posts";
import { ArticleReader } from "../../_components/ArticleReader";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const note = getPostsService().getPublicBySlug(slug);
  if (!note) return { title: "未找到笔记" };
  return {
    title: note.title,
    description: note.summary || undefined,
  };
}

export default async function NoteDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const note = getPostsService().getPublicBySlug(slug);
  if (!note || note.kind !== "note") {
    notFound();
  }

  const linkKinds = new Map(note.outboundLinks.map((l) => [l.slug, l.kind]));
  const { html, toc } = await renderMarkdownWithToc(
    note.content,
    (targetSlug) =>
      linkKinds.get(targetSlug) === "note"
        ? `/notes/${targetSlug}`
        : `/posts/${targetSlug}`,
  );

  return <ArticleReader post={note} html={html} toc={toc} />;
}
