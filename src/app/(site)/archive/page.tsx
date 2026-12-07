import type { Metadata } from "next";
import Link from "next/link";
import { getPostsService, type PostSummaryDto } from "@/server/modules/posts";
import { buildPageMetadata } from "@/server/modules/settings";
import { formatMonthDay, postHref } from "../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "归档",
    description: "按年份排列的全站文章与笔记索引",
    path: "/archive",
  });
}

export default function ArchivePage() {
  const all = getPostsService().listPublic({ page: 1, size: 100 }).items;

  const byYear = new Map<number, PostSummaryDto[]>();
  for (const item of all) {
    const date = new Date(item.publishedAt ?? item.createdAt);
    const year = date.getFullYear();
    const list = byYear.get(year) ?? [];
    list.push(item);
    byYear.set(year, list);
  }

  const years = [...byYear.entries()].sort((a, b) => b[0] - a[0]);

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <h1 className="page-title">归档</h1>
        <p className="page-desc">
          全站已公开的长文与数字花园笔记年表，共收录 {all.length} 篇。
        </p>
      </header>

      {years.length === 0 ? (
        <div className="empty-sheet">暂无已归档的内容。</div>
      ) : (
        <div>
          {years.map(([year, items]) => (
            <section key={year} className="archive-year-block">
              <h2 className="archive-year">{year}</h2>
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
                    <span className="archive-kind">
                      {item.kind === "note" ? "笔记" : "文章"}
                    </span>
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
