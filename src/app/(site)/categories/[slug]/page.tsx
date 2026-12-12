import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPostsService } from "@/server/modules/posts";
import { buildPageMetadata } from "@/server/modules/settings";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import { formatEditorialDate, postHref } from "../../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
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
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const cat = getTaxonomyService().getCategoryBySlug(slug);
  if (!cat) notFound();

  const result = getPostsService().listPublic({
    category: cat.slug,
    page: 1,
    size: 50,
  });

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
      )}
    </div>
  );
}
