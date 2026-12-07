import type { Metadata } from "next";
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
  return (
    <div className="sheet-enter">
      <header className="page-head">
        <h1 className="page-title">搜索</h1>
        <p className="page-desc">
          全文索引覆盖所有已公开的长文、数字花园笔记与书签收藏，支持中英文子串匹配。
        </p>
      </header>
      <SearchClient initialQuery={sp.q ?? ""} />
    </div>
  );
}
