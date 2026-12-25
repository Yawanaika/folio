import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRequestPublicPostBySlug } from "@/server/loaders";
import { postSlugSchema } from "@/server/modules/posts";
import {
  buildPageMetadata,
  extractPlainExcerpt,
} from "@/server/modules/settings";
import { StandalonePageView } from "../_components/StandalonePageView";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  if (!postSlugSchema.safeParse(slug).success) {
    return buildPageMetadata({
      title: "未找到页面",
      path: `/${encodeURIComponent(slug)}`,
      robots: { index: false, follow: false },
    });
  }
  const page = getRequestPublicPostBySlug(slug);
  if (!page || page.kind !== "page") {
    return buildPageMetadata({
      title: "未找到页面",
      path: `/${encodeURIComponent(slug)}`,
      robots: { index: false, follow: false },
    });
  }

  return buildPageMetadata({
    title: page.title,
    description:
      page.summary || extractPlainExcerpt(page.content) || undefined,
    path: `/${encodeURIComponent(page.slug)}`,
    image: page.cover,
    imageAlt: page.title,
  });
}

export default async function StandalonePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!postSlugSchema.safeParse(slug).success) {
    notFound();
  }
  const page = getRequestPublicPostBySlug(slug);
  if (!page || page.kind !== "page") {
    notFound();
  }

  return <StandalonePageView page={page} />;
}
