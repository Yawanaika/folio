import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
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
  const post = getRequestPublicPostBySlug(slug);
  if (!post || post.kind === "page") {
    notFound();
  }
  if (post.kind === "note") {
    permanentRedirect(`/notes/${encodeURIComponent(post.slug)}`);
  }

  const linkKinds = new Map(post.outboundLinks.map((l) => [l.slug, l.kind]));
  const linkKey = post.outboundLinks.map((l) => `${l.slug}:${l.kind}`).join(",");
  const { html, toc } = await renderMarkdownWithTocCached(
    `post:${post.id}:${post.updatedAt}:${linkKey}`,
    post.content,
    (targetSlug) => postHref(linkKinds.get(targetSlug) ?? "post", targetSlug),
  );
  const initialComments = getCommentsService().listPublic("post", post.id);

  const settings = loadSafePublicSettings();
  const siteUrl = getPublicSiteUrl();
  const pageUrl = `${siteUrl}/posts/${encodeURIComponent(post.slug)}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        headline: post.title,
        description: post.summary || extractPlainExcerpt(post.content),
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
      />
    </>
  );
}
