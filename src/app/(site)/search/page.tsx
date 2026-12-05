import type { Metadata } from "next";
import { SearchClient } from "./SearchClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "搜索",
  description: "基于 SQLite FTS5 的全站中英文全文检索",
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const sp = await searchParams;
  return (
    <div className="sheet-enter">
      <header className="page-head">
        <h1 className="page-title">搜索</h1>
        <p className="page-desc">
          全文索引覆盖所有已公开的长文标题、摘要与正文，支持中英文子串匹配。
        </p>
      </header>
      <SearchClient initialQuery={sp.q ?? ""} />
    </div>
  );
}
