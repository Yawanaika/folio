import type { Metadata } from "next";
import { MAX_SEARCH_QUERY_LENGTH } from "@/lib/search-constants";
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

const VALID_SEARCH_KINDS = new Set([
  "article",
  "bookmark",
  "memo",
  "project",
  "anime",
  "album",
  "book",
  "series",
  "game",
] as const);

type InitialSearchKind =
  | ""
  | "article"
  | "bookmark"
  | "memo"
  | "project"
  | "anime"
  | "album"
  | "book"
  | "series"
  | "game";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kind?: string }>;
}) {
  const sp = await searchParams;
  const initialQuery = (sp.q ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim();
  const rawKind = (sp.kind ?? "").trim();
  const initialKind: InitialSearchKind = VALID_SEARCH_KINDS.has(
    rawKind as Exclude<InitialSearchKind, "">,
  )
    ? (rawKind as InitialSearchKind)
    : "";
  const initialError =
    initialQuery.length > MAX_SEARCH_QUERY_LENGTH
      ? `搜索关键词不能超过 ${MAX_SEARCH_QUERY_LENGTH} 个字符`
      : null;
  const initialResult =
    initialQuery && !initialError
      ? getSearchService().search({
          q: initialQuery,
          ...(initialKind ? { kind: initialKind } : {}),
          limit: 30,
        })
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
          全文检索覆盖已公开的文章、笔记、专栏、书单、碎碎念、书签、项目、动漫、相册与游戏档案，支持中英文子串匹配。
        </p>
      </header>
      <SearchClient
        key={`${initialQuery}:${initialKind}`}
        initialQuery={initialQuery}
        initialKind={initialKind}
        initialResult={initialResult}
        initialError={initialError}
      />
    </div>
  );
}
