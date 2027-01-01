import type { Metadata } from "next";
import { getServerContentAccessContext } from "@/server/auth/content-unlock";
import { renderMarkdownCached } from "@/server/markdown";
import { getMemosService } from "@/server/modules/memos";
import {
  buildPageMetadata,
  loadSafePublicSettings,
} from "@/server/modules/settings";
import { ProseBlurEnhancer } from "../_components/ProseBlurEnhancer";
import { MemosTimelineClient } from "./MemosTimelineClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title: "动态",
    description: "不成篇的灵光一闪、日常近况、阅读摘录与技术备忘",
    path: "/memos",
  });
}

function parsePageParam(raw: string | undefined): number {
  if (!raw || !/^\d+$/.test(raw.trim())) return 1;
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(n) || n < 1) return 1;
  return Math.min(n, 10_000);
}

export default async function MemosPage({
  searchParams,
}: {
  searchParams: Promise<{ tag?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const activeTag = sp.tag?.trim() || "";
  const page = parsePageParam(sp.page);

  const settings = loadSafePublicSettings();
  const memosService = getMemosService();
  const rawList = memosService.listPublic({
    tag: activeTag || undefined,
    page,
    size: 20,
  });
  const accessCtx = await getServerContentAccessContext();
  const initialData = {
    ...rawList,
    items: memosService.maskLockedItems(rawList.items, accessCtx),
  };

  const renderedEntries = await Promise.all(
    initialData.items
      .filter((item) => !item.locked && item.content.trim().length > 0)
      .map(async (item) => {
        const html = await renderMarkdownCached(
          `memo:${item.id}:${item.updatedAt}`,
          item.content,
        );
        return [item.id, html] as const;
      }),
  );
  const renderedHtmlById = Object.fromEntries(renderedEntries);

  return (
    <div id="memos-page-root" className="sheet-enter">
      <ProseBlurEnhancer containerId="memos-page-root" />
      <header className="page-head">
        <div className="page-kicker" aria-hidden="true">
          <span className="page-kicker-num">02</span>
          <span className="page-kicker-sep">/</span>
          <span>FIELD NOTES</span>
        </div>
        <h1 className="page-title">动态</h1>
        <p className="page-desc">
          一两句话的灵感切片、技术备忘与生活日常，共记录 {initialData.total} 条动态。
        </p>
      </header>

      <MemosTimelineClient
        key={`${activeTag}-${page}`}
        initialData={initialData}
        initialTag={activeTag}
        authorName={settings.author}
        authorAvatar={settings.hero.avatar}
        renderedHtmlById={renderedHtmlById}
      />
    </div>
  );
}
