import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { normalizeRouteSlugParam } from "@/lib/route-slug";
import { getPostsService } from "@/server/modules/posts";
import { buildPageMetadata } from "@/server/modules/settings";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import {
  buildPagedHref,
  formatEditorialDate,
  postHref,
} from "../../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
  const tag = getTaxonomyService().getTagBySlug(slug);
  if (!tag) {
    return buildPageMetadata({
      title: "标签不存在",
      path: `/tags/${encodeURIComponent(slug)}`,
      robots: { index: false, follow: false },
    });
  }
  return buildPageMetadata({
    title: `#${tag.name}`,
    description: `带有「${tag.name}」主题标签的全部公开内容`,
    path: `/tags/${encodeURIComponent(tag.slug)}`,
  });
}

export default async function TagDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { slug: rawSlug } = await params;
  const slug = normalizeRouteSlugParam(rawSlug);
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const tag = getTaxonomyService().getTagBySlug(slug);
  if (!tag) notFound();

  const result = getPostsService().listPublic({
    tag: tag.slug,
    page,
    size: 20,
  });
  const basePath = `/tags/${encodeURIComponent(tag.slug)}`;

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">TOPIC</span>
          <span className="page-kicker-sep">/</span>
          <span>TAG INDEX</span>
        </div>
        <h1 className="page-title">#{tag.name}</h1>
        <p className="page-desc">
          带有「{tag.name}」主题标签的内容，共 {result.total} 篇。
        </p>
      </header>

      {result.items.length === 0 ? (
        <div className="empty-sheet">该标签下暂无公开内容。</div>
      ) : (
        <>
          <ul className="entry-list">
            {result.items.map((item) => (
              <li key={item.id} className="entry-item">
                <div>
                  <h2 className="entry-title">
                    <Link href={postHref(item.kind, item.slug)}>
                      {item.title}
                    </Link>
                  </h2>
                  {item.summary ? (
                    <p className="entry-summary">{item.summary}</p>
                  ) : null}
                </div>
                <time
                  className="entry-date"
                  dateTime={item.publishedAt ?? item.createdAt}
                >
                  {formatEditorialDate(item.publishedAt ?? item.createdAt)}
                </time>
              </li>
            ))}
          </ul>

          {result.totalPages > 1 ? (
            <nav className="pagination-bar" aria-label="标签分页">
              <span>
                第 {result.page} / {result.totalPages} 页
              </span>
              <div className="pagination-links">
                {result.page > 1 ? (
                  <Link href={buildPagedHref(basePath, result.page - 1)}>
                    ← 上一页
                  </Link>
                ) : null}
                {result.page < result.totalPages ? (
                  <Link href={buildPagedHref(basePath, result.page + 1)}>
                    下一页 →
                  </Link>
                ) : null}
              </div>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
