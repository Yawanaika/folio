import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { getPostsService } from "@/server/modules/posts";
import { buildPageMetadata } from "@/server/modules/settings";
import { getTaxonomyService } from "@/server/modules/taxonomy";
import {
  buildPagedHref,
  formatEditorialDate,
  postHref,
} from "../_components/format";
import { PostsPageHeader } from "../_components/PostsPageHeader";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "文章",
    description: "全部已发布文章目录与时间归档",
    path: "/posts",
  });
}

function parsePageParam(raw: string | undefined): number {
  if (!raw || !/^\d+$/.test(raw.trim())) return 1;
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(n) || n < 1) return 1;
  return Math.min(n, 10_000);
}

export default async function PostsIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const page = parsePageParam(sp.page);
  const activeCategory = sp.category?.trim() || undefined;

  const categories = getTaxonomyService()
    .listCategories()
    .filter((c) => c.postCount > 0);

  const result = getPostsService().listPublic({
    category: activeCategory,
    page,
    size: 12,
  });

  function buildPageHref(nextPage: number): string {
    return buildPagedHref("/posts", nextPage, { category: activeCategory });
  }

  return (
    <div className="sheet-enter">
      <PostsPageHeader
        activeView="list"
        description={`记录思考、工程实践与日常写作，共 ${result.total} 篇。`}
      />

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
          {result.items.map((item, idx) => (
            <li
              key={item.id}
              className="entry-item entry-item-numbered stagger-item"
              style={{ "--stagger-i": Math.min(idx, 8) } as CSSProperties}
            >
              <span className="entry-num" aria-hidden="true">
                {String((page - 1) * 12 + idx + 1).padStart(2, "0")}
              </span>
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
