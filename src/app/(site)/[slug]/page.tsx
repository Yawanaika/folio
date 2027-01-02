import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { normalizeRouteSlugParam } from "@/lib/route-slug";
import {
  getServerContentAccessContext,
  hasContentAccess,
} from "@/server/auth/content-unlock";
import { getDb } from "@/server/db/client";
import { getRequestPublicPostBySlug } from "@/server/loaders";
import { redactBlurredUrlsInText } from "@/server/modules/media/blur";
import { getPostsService, postSlugSchema } from "@/server/modules/posts";
import {
  buildPageMetadata,
  extractPlainExcerpt,
} from "@/server/modules/settings";
import { ContentLockGate } from "../_components/ContentLockGate";
import { StandalonePageView } from "../_components/StandalonePageView";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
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

  const isRestricted = page.visibility && page.visibility !== "public";
  const db = getDb();
  const safeDescription = isRestricted
    ? "此页面已设置访问权限"
    : redactBlurredUrlsInText(page.summary, db) ||
      extractPlainExcerpt(redactBlurredUrlsInText(page.content, db)) ||
      undefined;
  return buildPageMetadata({
    title: page.title,
    description: safeDescription,
    path: `/${encodeURIComponent(page.slug)}`,
    image: isRestricted ? undefined : page.cover,
    imageAlt: page.title,
    robots: isRestricted ? { index: false, follow: false } : undefined,
  });
}

export default async function StandalonePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
  if (!postSlugSchema.safeParse(slug).success) {
    notFound();
  }
  const page = getRequestPublicPostBySlug(slug);
  if (!page || page.kind !== "page") {
    notFound();
  }

  const accessMeta = getPostsService().getAccessMetaById(page.id);
  const accessCtx = await getServerContentAccessContext();
  const allowed = hasContentAccess({
    targetType: "post",
    id: page.id,
    visibility: accessMeta?.visibility ?? page.visibility,
    accessPasswordHash: accessMeta?.accessPasswordHash,
    context: accessCtx,
  });

  if (!allowed) {
    return (
      <section className="sheet-enter standalone-page">
        <header className="page-head">
          <h1 className="page-title">{page.title}</h1>
        </header>
        <ContentLockGate
          key={page.id}
          targetType="post"
          targetId={page.id}
          visibility={accessMeta?.visibility ?? "password"}
          hint={accessMeta?.accessHint || page.accessHint}
        />
      </section>
    );
  }

  return <StandalonePageView page={page} />;
}
