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
  const post = getPostsService().getPublicBySlug(slug);
  if (!post) return { title: "未找到文章" };
  return {
    title: post.title,
    description: post.summary || undefined,
    openGraph: {
      title: post.title,
      description: post.summary || undefined,
      type: "article",
      ...(post.cover ? { images: [post.cover] } : {}),
    },
  };
}

export default async function PostDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = getPostsService().getPublicBySlug(slug);
  if (!post || post.kind === "page") {
    notFound();
  }

  const linkKinds = new Map(post.outboundLinks.map((l) => [l.slug, l.kind]));
  const { html, toc } = await renderMarkdownWithToc(
    post.content,
    (targetSlug) =>
      linkKinds.get(targetSlug) === "note"
        ? `/notes/${targetSlug}`
        : `/posts/${targetSlug}`,
  );

  return <ArticleReader post={post} html={html} toc={toc} />;
}
