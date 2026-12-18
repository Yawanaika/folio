import type { Metadata } from "next";
import { getBookmarksService } from "@/server/modules/bookmarks";
import { buildPageMetadata } from "@/server/modules/settings";
import { BookmarksClient } from "./BookmarksClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "书签",
    description: "分类整理的常用链接、效率工具与灵感书签收藏",
    path: "/bookmarks",
  });
}

export default async function BookmarksPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const sp = await searchParams;
  const service = getBookmarksService();
  const items = service.listPublic();
  const categories = service.listPublicCategories();

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">06</span>
          <span className="page-kicker-sep">/</span>
          <span>DIRECTORY</span>
        </div>
        <h1 className="page-title">书签</h1>
        <p className="page-desc">
          日常收集的技术文档、实用工具与值得反复回看的网页，共收录 {items.length} 条书签、{categories.length} 个分类（亦可直接在全局搜索中检索）。
        </p>
      </header>
      <BookmarksClient
        key={sp.category?.trim() || ""}
        items={items}
        categories={categories}
        initialCategory={sp.category?.trim() || ""}
      />
    </div>
  );
}
