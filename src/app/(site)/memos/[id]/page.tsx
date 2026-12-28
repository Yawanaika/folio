import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getServerContentAccessContext,
  hasContentAccess,
} from "@/server/auth/content-unlock";
import { renderMarkdownCached } from "@/server/markdown";
import { getCommentsService } from "@/server/modules/comments";
import { getMemosService } from "@/server/modules/memos";
import {
  buildPageMetadata,
  extractPlainExcerpt,
  loadSafePublicSettings,
} from "@/server/modules/settings";
import { ContentLockGate } from "../../_components/ContentLockGate";
import { ProseBlurEnhancer } from "../../_components/ProseBlurEnhancer";
import { MemoDetailClient } from "./MemoDetailClient";

export const dynamic = "force-dynamic";

function parseMemoId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  return n;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id: rawId } = await params;
  const id = parseMemoId(rawId);
  if (!id) {
    return buildPageMetadata({
      title: "未找到动态",
      path: `/memos/${encodeURIComponent(rawId)}`,
      robots: { index: false, follow: false },
    });
  }
  const memo = getMemosService().getPublicById(id);
  if (!memo) {
    return buildPageMetadata({
      title: "未找到动态",
      path: `/memos/${id}`,
      robots: { index: false, follow: false },
    });
  }
  const isRestricted = memo.visibility && memo.visibility !== "public";
  const excerpt = isRestricted
    ? "此条动态已设置访问权限"
    : extractPlainExcerpt(memo.content, 160);
  const title = isRestricted
    ? `动态 #${memo.id}`
    : excerpt.slice(0, 48) || `动态 #${memo.id}`;

  return buildPageMetadata({
    title,
    description: excerpt,
    path: `/memos/${memo.id}`,
    robots: isRestricted ? { index: false, follow: false } : undefined,
  });
}

export default async function MemoDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  const id = parseMemoId(rawId);
  if (!id) notFound();

  const memosService = getMemosService();
  const memo = memosService.getPublicById(id);
  if (!memo) notFound();

  const accessMeta = memosService.getAccessMetaById(memo.id);
  const accessCtx = await getServerContentAccessContext();
  const allowed = hasContentAccess({
    targetType: "memo",
    id: memo.id,
    visibility: accessMeta?.visibility ?? memo.visibility,
    accessPasswordHash: accessMeta?.accessPasswordHash,
    context: accessCtx,
  });

  const settings = loadSafePublicSettings();

  return (
    <div id={`folio-memo-detail-${memo.id}`} className="sheet-enter">
      <header className="page-head">
        <div className="page-kicker">
          <Link href="/memos" className="section-more">
            ← 返回全部动态
          </Link>
          <span className="page-kicker-sep">/</span>
          <span>MEMO #{memo.id}</span>
        </div>
        <h1 className="page-title">碎碎念 #{memo.id}</h1>
      </header>

      {!allowed ? (
        <ContentLockGate
          key={memo.id}
          targetType="memo"
          targetId={memo.id}
          visibility={accessMeta?.visibility ?? "password"}
          hint={accessMeta?.accessHint || memo.accessHint}
        />
      ) : (
        <>
          <MemoDetailClient
            key={memo.id}
            memo={memo}
            html={await renderMarkdownCached(
              `memo:${memo.id}:${memo.updatedAt}`,
              memo.content,
            )}
            authorName={settings.author || settings.title}
            authorAvatar={settings.hero.avatar}
            initialComments={getCommentsService().listPublic("memo", memo.id)}
          />
          <ProseBlurEnhancer containerId={`folio-memo-detail-${memo.id}`} />
        </>
      )}
    </div>
  );
}
