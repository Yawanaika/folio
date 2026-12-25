import type { Metadata } from "next";
import Link from "next/link";
import { getPostsService, type PostSummaryDto } from "@/server/modules/posts";
import { buildPageMetadata } from "@/server/modules/settings";
import { formatMonthDay, postHref } from "../_components/format";
import { PostsPageHeader } from "../_components/PostsPageHeader";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "归档 · 文章",
    description: "按年份排列的全部文章时间轴索引",
    path: "/archive",
  });
}

const SHANGHAI_YEAR_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
});

export default function ArchivePage() {
  const res = getPostsService().listPublic({ page: 1, size: 100 });
  const all = res.items;

  const byYear = new Map<number, PostSummaryDto[]>();
  for (const item of all) {
    const date = new Date(item.publishedAt ?? item.createdAt);
    const year = Number(SHANGHAI_YEAR_FMT.format(date));
    const list = byYear.get(year) ?? [];
    list.push(item);
    byYear.set(year, list);
  }

  const years = [...byYear.entries()].sort((a, b) => b[0] - a[0]);

  return (
    <div className="sheet-enter">
      <PostsPageHeader
        activeView="archive"
        description={
          res.total > all.length
            ? `按年份排列的文章时间轴，共收录 ${res.total} 篇（展示最近 ${all.length} 篇）。`
            : `按年份排列的全部文章时间轴，共收录 ${res.total} 篇。`
        }
      />

      {years.length === 0 ? (
        <div className="empty-sheet">暂无已归档的内容。</div>
      ) : (
        <div>
          {years.map(([year, items]) => (
            <section key={year} className="archive-year-block">
              <div className="archive-year-col">
                <h2 className="archive-year">{year}</h2>
                <span className="archive-year-count">{items.length} 篇</span>
              </div>
              <ul className="archive-rows">
                {items.map((item) => (
                  <li key={item.id} className="archive-row">
                    <time
                      className="archive-date"
                      dateTime={item.publishedAt ?? item.createdAt}
                    >
                      {formatMonthDay(item.publishedAt ?? item.createdAt)}
                    </time>
                    <Link
                      href={postHref(item.kind, item.slug)}
                      className="archive-title"
                    >
                      {item.title}
                    </Link>
                    <span className="archive-leader" aria-hidden="true" />
                    {item.category ? (
                      <span className="archive-kind">{item.category.name}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
