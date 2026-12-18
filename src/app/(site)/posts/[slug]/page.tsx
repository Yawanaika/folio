import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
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
  const post = postSlugSchema.safeParse(slug).success
    ? getPostsService().getPublicBySlug(slug)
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
  return buildPageMetadata({
    title: post.title,
    description: post.summary || extractPlainExcerpt(post.content),
    path: `${canonicalPrefix}${encodeURIComponent(post.slug)}`,
    image: post.cover,
    imageAlt: post.title,
    type: "article",
    article: {
      publishedTime: post.publishedAt ?? post.createdAt,
      modifiedTime: post.updatedAt,
      authors: settings.author ? [settings.author] : undefined,
      tags: post.tags.map((t) => t.name),
      section: post.category?.name,
    },
  });
}

export default async function PostDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!postSlugSchema.safeParse(slug).success) {
    notFound();
  }
  const post = getPostsService().getPublicBySlug(slug);
  if (!post || post.kind === "page") {
    notFound();
  }
  if (post.kind === "note") {
    permanentRedirect(`/notes/${encodeURIComponent(post.slug)}`);
  }

  const linkKinds = new Map(post.outboundLinks.map((l) => [l.slug, l.kind]));
  const { html, toc } = await renderMarkdownWithToc(
    post.content,
    (targetSlug) => postHref(linkKinds.get(targetSlug) ?? "post", targetSlug),
  );

  return <ArticleReader post={post} html={html} toc={toc} />;
}
