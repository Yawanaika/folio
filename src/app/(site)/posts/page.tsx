import type { Metadata } from "next";
import Link from "next/link";
import { getPostsService } from "@/server/modules/posts";
import { buildPageMetadata } from "@/server/modules/settings";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import { formatEditorialDate, postHref } from "../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "文章",
    description: "全部已发布长文目录",
    path: "/posts",
  });
}

export default async function PostsIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const activeCategory = sp.category?.trim() || undefined;

  const categories = getTaxonomyService()
    .listCategories()
    .filter((c) => c.postCount > 0);

  const result = getPostsService().listPublic({
    kind: "post",
    category: activeCategory,
    page,
    size: 12,
  });

  function buildPageHref(nextPage: number): string {
    const q = new URLSearchParams();
    if (activeCategory) q.set("category", activeCategory);
    if (nextPage > 1) q.set("page", String(nextPage));
    const qs = q.toString();
    return qs ? `/posts?${qs}` : "/posts";
  }

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <h1 className="page-title">文章</h1>
        <p className="page-desc">
          较完整成篇的思考、工程实践与长周期主题记录，共 {result.total} 篇。
        </p>
      </header>

      {categories.length > 0 ? (
        <nav className="filter-tabs" aria-label="按分类筛选">
          <Link
            href="/posts"
            className={`filter-tab${!activeCategory ? " active" : ""}`}
          >
            全部
          </Link>
          {categories.map((cat) => (
            <Link
              key={cat.id}
              href={`/posts?category=${encodeURIComponent(cat.slug)}`}
              className={`filter-tab${activeCategory === cat.slug ? " active" : ""}`}
            >
              {cat.name}
            </Link>
          ))}
        </nav>
      ) : null}

      {result.items.length === 0 ? (
        <div className="empty-sheet">当前分类下暂无已发布文章。</div>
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
                <div className="meta-line">
                  {item.category ? (
                    <Link
                      href={`/categories/${encodeURIComponent(item.category.slug)}`}
                    >
                      {item.category.name}
                    </Link>
                  ) : null}
                  {item.category && item.readingTime > 0 ? (
                    <span className="meta-sep">/</span>
                  ) : null}
                  {item.readingTime > 0 ? (
                    <span>约 {item.readingTime} 分钟</span>
                  ) : null}
                  {item.tags.length > 0 ? (
                    <>
                      <span className="meta-sep">/</span>
                      <span>
                        {item.tags.map((t) => `#${t.name}`).join(" ")}
                      </span>
                    </>
                  ) : null}
                </div>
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

      {result.totalPages > 1 ? (
        <nav className="pagination-bar" aria-label="分页导航">
          <span>
            第 {result.page} / {result.totalPages} 页
          </span>
          <div className="pagination-links">
            {result.page > 1 ? (
              <Link href={buildPageHref(result.page - 1)}>← 上一页</Link>
            ) : null}
            {result.page < result.totalPages ? (
              <Link href={buildPageHref(result.page + 1)}>下一页 →</Link>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
