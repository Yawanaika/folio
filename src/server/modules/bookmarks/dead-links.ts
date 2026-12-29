import "server-only";
import { eq } from "drizzle-orm";
import { acknowledgeDbWrite } from "@/server/cache/runtime-cache";
import { getDb, type AppDatabase } from "@/server/db/client";
import { bookmark, post, siteSetting } from "@/server/db/schema";
import {
  extractExternalUrlsFromMarkdown,
  probeExternalLink,
} from "@/server/storage/link-probe";

export const DEAD_LINK_REPORT_KEY = "private.deadLinkReport";

export interface DeadLinkSourceRef {
  type: "bookmark" | "post";
  id: number;
  label: string;
}

export interface BrokenLinkEntry {
  url: string;
  statusCode: number | null;
  error: string;
  sources: DeadLinkSourceRef[];
}

export interface DeadLinkReportDto {
  checkedAt: string;
  scope: "all" | "bookmarks" | "posts";
  totalScanned: number;
  okCount: number;
  brokenCount: number;
  broken: BrokenLinkEntry[];
}

export function getLastDeadLinkReport(
  db: AppDatabase = getDb(),
): DeadLinkReportDto | null {
  const row = db
    .select({ valueJson: siteSetting.valueJson })
    .from(siteSetting)
    .where(eq(siteSetting.key, DEAD_LINK_REPORT_KEY))
    .get();
  if (!row || typeof row.valueJson !== "object" || row.valueJson === null) {
    return null;
  }
  const obj = row.valueJson as Partial<DeadLinkReportDto>;
  if (typeof obj.checkedAt !== "string" || !Array.isArray(obj.broken)) {
    return null;
  }
  return {
    checkedAt: obj.checkedAt,
    scope:
      obj.scope === "bookmarks" || obj.scope === "posts" ? obj.scope : "all",
    totalScanned: Number(obj.totalScanned ?? 0),
    okCount: Number(obj.okCount ?? 0),
    brokenCount: Number(obj.brokenCount ?? obj.broken.length),
    broken: obj.broken,
  };
}

export async function runDeadLinkScan(
  db: AppDatabase = getDb(),
  options: {
    scope?: "all" | "bookmarks" | "posts";
    maxUrls?: number;
    fetcher?: typeof fetch;
    persist?: boolean;
    signal?: AbortSignal;
    deadlineMs?: number;
  } = {},
): Promise<DeadLinkReportDto> {
  const scope = options.scope ?? "all";
  const maxUrls = Math.min(300, Math.max(1, options.maxUrls ?? 150));
  const urlSources = new Map<string, DeadLinkSourceRef[]>();

  const registerUrl = (rawUrl: string, ref: DeadLinkSourceRef) => {
    const clean = rawUrl.trim();
    if (!clean) return;
    const list = urlSources.get(clean) ?? [];
    if (!list.some((s) => s.type === ref.type && s.id === ref.id)) {
      list.push(ref);
    }
    urlSources.set(clean, list);
  };

  if (scope === "all" || scope === "bookmarks") {
    const bRows = db
      .select({ id: bookmark.id, title: bookmark.title, url: bookmark.url })
      .from(bookmark)
      .all();
    for (const b of bRows) {
      registerUrl(b.url, {
        type: "bookmark",
        id: b.id,
        label: `书签：${b.title || b.url}`,
      });
    }
  }

  if (scope === "all" || scope === "posts") {
    const pRows = db
      .select({
        id: post.id,
        title: post.title,
        kind: post.kind,
        content: post.content,
      })
      .from(post)
      .where(eq(post.status, "published"))
      .all();
    for (const p of pRows) {
      const urls = extractExternalUrlsFromMarkdown(p.content);
      for (const u of urls) {
        registerUrl(u, {
          type: "post",
          id: p.id,
          label: `${p.kind === "note" ? "笔记" : "文章"}《${p.title}》`,
        });
      }
    }
  }

  const urlsToProbe = [...urlSources.keys()].slice(0, maxUrls);
  const broken: BrokenLinkEntry[] = [];
  let okCount = 0;
  let cursor = 0;
  const CONCURRENCY = 6;
  const deadlineAt =
    options.deadlineMs && options.deadlineMs > 0
      ? Date.now() + options.deadlineMs
      : null;

  const worker = async () => {
    while (cursor < urlsToProbe.length) {
      if (options.signal?.aborted) break;
      const remainingMs =
        deadlineAt !== null ? deadlineAt - Date.now() : undefined;
      if (remainingMs !== undefined && remainingMs <= 0) break;

      const targetUrl = urlsToProbe[cursor]!;
      cursor += 1;
      const result = await probeExternalLink(targetUrl, {
        fetcher: options.fetcher,
        signal: options.signal,
        ...(remainingMs !== undefined
          ? { timeoutMs: Math.min(8_000, Math.max(500, remainingMs)) }
          : {}),
      });
      if (options.signal?.aborted) break;
      if (result.ok) {
        okCount += 1;
      } else {
        broken.push({
          url: targetUrl,
          statusCode: result.statusCode,
          error: result.error,
          sources: urlSources.get(targetUrl) ?? [],
        });
      }
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(CONCURRENCY, Math.max(1, urlsToProbe.length)) },
      () => worker(),
    ),
  );

  const report: DeadLinkReportDto = {
    checkedAt: new Date().toISOString(),
    scope,
    totalScanned: okCount + broken.length,
    okCount,
    brokenCount: broken.length,
    broken,
  };

  if (options.persist !== false && !options.signal?.aborted) {
    const now = new Date();
    db.insert(siteSetting)
      .values({
        key: DEAD_LINK_REPORT_KEY,
        valueJson: report,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: siteSetting.key,
        set: { valueJson: report, updatedAt: now },
      })
      .run();
    acknowledgeDbWrite(db);
  }

  return report;
}
