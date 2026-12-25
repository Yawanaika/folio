import type { Metadata } from "next";
import { getSearchService } from "@/server/modules/search";
import { buildPageMetadata } from "@/server/modules/settings";
import { SearchClient } from "./SearchClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "搜索",
    description: "基于 SQLite FTS5 的全站中英文全文检索",
    path: "/search",
  });
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const sp = await searchParams;
  const initialQuery = (sp.q ?? "").trim().slice(0, 120);
  const initialResult = initialQuery
    ? getSearchService().search({ q: initialQuery, limit: 30 })
    : null;

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">INDEX</span>
          <span className="page-kicker-sep">/</span>
          <span>FULL-TEXT SEARCH</span>
        </div>
        <h1 className="page-title">搜索</h1>
        <p className="page-desc">
          全文索引覆盖所有已公开的文章与书签收藏，支持中英文子串匹配。
        </p>
      </header>
      <SearchClient
        key={initialQuery}
        initialQuery={initialQuery}
        initialResult={initialResult}
      />
    </div>
  );
}
