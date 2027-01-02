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
  const cat = getTaxonomyService().getCategoryBySlug(slug);
  if (!cat) {
    return buildPageMetadata({
      title: "分类不存在",
      path: `/categories/${encodeURIComponent(slug)}`,
      robots: { index: false, follow: false },
    });
  }
  return buildPageMetadata({
    title: `分类：${cat.name}`,
    description: cat.description || `收录在「${cat.name}」分类下的全部公开内容`,
    path: `/categories/${encodeURIComponent(cat.slug)}`,
  });
}

export default async function CategoryDetailPage({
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
  const cat = getTaxonomyService().getCategoryBySlug(slug);
  if (!cat) notFound();

  const result = getPostsService().listPublic({
    category: cat.slug,
    page,
    size: 20,
  });
  const basePath = `/categories/${encodeURIComponent(cat.slug)}`;

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">SECTION</span>
          <span className="page-kicker-sep">/</span>
          <span>CATEGORY</span>
        </div>
        <h1 className="page-title">{cat.name}</h1>
        <p className="page-desc">
          {cat.description || `收录在「${cat.name}」分类下的全部内容，共 ${result.total} 篇。`}
        </p>
      </header>

      {result.items.length === 0 ? (
        <div className="empty-sheet">该分类下暂无公开内容。</div>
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
            <nav className="pagination-bar" aria-label="分类分页">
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
