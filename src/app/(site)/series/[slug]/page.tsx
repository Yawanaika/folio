import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { normalizeRouteSlugParam } from "@/lib/route-slug";
import { getSeriesService, seriesSlugSchema } from "@/server/modules/series";
import { buildPageMetadata } from "@/server/modules/settings";
import { formatEditorialDate, postHref } from "../../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
  const detail = seriesSlugSchema.safeParse(slug).success
    ? getSeriesService().getPublicBySlug(slug)
    : null;
  if (!detail) {
    return buildPageMetadata({
      title: "专栏不存在",
      path: `/series/${encodeURIComponent(slug)}`,
      robots: { index: false, follow: false },
    });
  }
  return buildPageMetadata({
    title: `${detail.title} · 专栏`,
    description: detail.description || `专栏《${detail.title}》共 ${detail.postCount} 篇连载`,
    path: `/series/${encodeURIComponent(detail.slug)}`,
    image: detail.cover || undefined,
  });
}

export default async function SeriesDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
  if (!seriesSlugSchema.safeParse(slug).success) {
    notFound();
  }
  const detail = getSeriesService().getPublicBySlug(slug);
  if (!detail) {
    notFound();
  }

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker">
          <Link href="/series">SERIES</Link>
          <span className="page-kicker-sep" aria-hidden="true">/</span>
          <span>共 {detail.posts.length} 篇连载</span>
        </div>
        <h1 className="page-title">{detail.title}</h1>
        {detail.description ? (
          <p className="page-desc">{detail.description}</p>
        ) : null}
      </header>

      {detail.posts.length === 0 ? (
        <div className="empty-sheet">此专栏暂无已发布章节。</div>
      ) : (
        <ol className="entry-list">
          {detail.posts.map((chapter, idx) => (
            <li
              key={chapter.id}
              className="entry-item entry-item-numbered"
            >
              <span className="entry-num" aria-hidden="true">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <div>
                <h2 className="entry-title">
                  <Link href={postHref(chapter.kind, chapter.slug)}>
                    {chapter.title}
                    {chapter.locked ? (
                      <span className="entry-lock-tag">加密</span>
                    ) : null}
                  </Link>
                </h2>
                {chapter.summary ? (
                  <p className="entry-summary">{chapter.summary}</p>
                ) : null}
                <div className="meta-line">
                  <span>{chapter.kind === "note" ? "花园笔记" : "长文"}</span>
                  {chapter.readingTime > 0 ? (
                    <>
                      <span className="meta-sep">/</span>
                      <span>约 {chapter.readingTime} 分钟</span>
                    </>
                  ) : null}
                </div>
              </div>
              {chapter.publishedAt ? (
                <time className="entry-date" dateTime={chapter.publishedAt}>
                  {formatEditorialDate(chapter.publishedAt)}
                </time>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
