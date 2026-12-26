import type { Metadata } from "next";
import { getBooksService } from "@/server/modules/books";
import { buildPageMetadata } from "@/server/modules/settings";
import { BooksShowcaseClient } from "./BooksShowcaseClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "书单",
    description: "案头在读、读过与摘录的书架与读书笔记",
    path: "/books",
  });
}

export default function BooksPage() {
  const initialData = getBooksService().listPublic();

  return (
    <div className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">07</span>
          <span className="page-kicker-sep">/</span>
          <span>READING SHELF</span>
        </div>
        <h1 className="page-title">案头书单</h1>
        <p className="page-desc">
          翻过的纸页、划线的句子与写下的读书笔记，共藏 {initialData.total} 册
          {initialData.counts.reading > 0
            ? `（当前在读 ${initialData.counts.reading} 册）`
            : ""}
          。
        </p>
      </header>

      <BooksShowcaseClient data={initialData} />
    </div>
  );
}
