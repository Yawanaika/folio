import "server-only";
import { desc } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/server/db/client";
import { getPublicSiteUrl } from "@/server/env";
import {
  post,
  postLink,
  type PostKind,
  type PostMaturity,
} from "@/server/db/schema";
import { extractInternalLinks } from "@/server/markdown";

export interface DanglingWikilinkEntry {
  slug: string;
  sources: Array<{
    id: number;
    kind: PostKind;
    title: string;
    slug: string;
  }>;
}

export interface OrphanNoteEntry {
  id: number;
  title: string;
  slug: string;
  maturity: PostMaturity | null;
  outboundCount: number;
  updatedAt: string;
}

export interface StaleSeedlingEntry {
  id: number;
  title: string;
  slug: string;
  updatedAt: string;
  daysStale: number;
}

export interface DigitalGardenHealthReport {
  summary: {
    totalNotes: number;
    seedlingCount: number;
    buddingCount: number;
    evergreenCount: number;
    danglingLinkCount: number;
    orphanNoteCount: number;
    staleSeedlingCount: number;
  };
  danglingLinks: DanglingWikilinkEntry[];
  orphanNotes: OrphanNoteEntry[];
  staleSeedlings: StaleSeedlingEntry[];
}

export function getDigitalGardenHealth(
  db: AppDatabase = getDb(),
  options: { staleDays?: number; nowMs?: number } = {},
): DigitalGardenHealthReport {
  const staleDays = options.staleDays ?? 30;
  const nowMs = options.nowMs ?? Date.now();
  const staleCutoffMs = nowMs - staleDays * 86_400_000;

  const allPosts = db
    .select({
      id: post.id,
      kind: post.kind,
      status: post.status,
      maturity: post.maturity,
      title: post.title,
      slug: post.slug,
      content: post.content,
      updatedAt: post.updatedAt,
    })
    .from(post)
    .orderBy(desc(post.updatedAt))
    .all();

  const existingSlugs = new Set(allPosts.map((p) => p.slug.toLowerCase()));

  const siteUrl = getPublicSiteUrl();
  // 1. Dangling [[wikilinks]] & broken internal post/note references
  const danglingMap = new Map<string, DanglingWikilinkEntry["sources"]>();
  for (const row of allPosts) {
    if (row.status === "archived") continue;
    const targets = extractInternalLinks(row.content, { siteUrl });
    for (const targetSlug of targets) {
      const norm = targetSlug.trim().toLowerCase();
      if (!norm || existingSlugs.has(norm)) continue;
      const list = danglingMap.get(norm) ?? [];
      if (!list.some((s) => s.id === row.id)) {
        list.push({
          id: row.id,
          kind: row.kind,
          title: row.title,
          slug: row.slug,
        });
      }
      danglingMap.set(norm, list);
    }
  }

  const danglingLinks: DanglingWikilinkEntry[] = Array.from(
    danglingMap.entries(),
  )
    .map(([slug, sources]) => ({ slug, sources }))
    .sort(
      (a, b) =>
        b.sources.length - a.sources.length || a.slug.localeCompare(b.slug),
    );

  // 2. Link graph counts from post_link
  const links = db
    .select({
      sourcePostId: postLink.sourcePostId,
      targetPostId: postLink.targetPostId,
    })
    .from(postLink)
    .all();
  const inboundCount = new Map<number, number>();
  const outboundCount = new Map<number, number>();
  for (const l of links) {
    inboundCount.set(l.targetPostId, (inboundCount.get(l.targetPostId) ?? 0) + 1);
    outboundCount.set(
      l.sourcePostId,
      (outboundCount.get(l.sourcePostId) ?? 0) + 1,
    );
  }

  const publishedNotes = allPosts.filter(
    (p) => p.kind === "note" && p.status === "published",
  );

  let seedlingCount = 0;
  let buddingCount = 0;
  let evergreenCount = 0;

  const orphanNotes: OrphanNoteEntry[] = [];
  const staleSeedlings: StaleSeedlingEntry[] = [];

  for (const note of publishedNotes) {
    if (note.maturity === "evergreen") evergreenCount += 1;
    else if (note.maturity === "budding") buddingCount += 1;
    else seedlingCount += 1;

    const inDeg = inboundCount.get(note.id) ?? 0;
    const outDeg = outboundCount.get(note.id) ?? 0;
    if (inDeg === 0) {
      orphanNotes.push({
        id: note.id,
        title: note.title,
        slug: note.slug,
        maturity: note.maturity,
        outboundCount: outDeg,
        updatedAt: note.updatedAt.toISOString(),
      });
    }

    if (
      (note.maturity === "seedling" || note.maturity === null) &&
      note.updatedAt.getTime() <= staleCutoffMs
    ) {
      const daysStale = Math.max(
        staleDays,
        Math.floor((nowMs - note.updatedAt.getTime()) / 86_400_000),
      );
      staleSeedlings.push({
        id: note.id,
        title: note.title,
        slug: note.slug,
        updatedAt: note.updatedAt.toISOString(),
        daysStale,
      });
    }
  }

  orphanNotes.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  staleSeedlings.sort((a, b) => b.daysStale - a.daysStale);

  return {
    summary: {
      totalNotes: publishedNotes.length,
      seedlingCount,
      buddingCount,
      evergreenCount,
      danglingLinkCount: danglingLinks.length,
      orphanNoteCount: orphanNotes.length,
      staleSeedlingCount: staleSeedlings.length,
    },
    danglingLinks,
    orphanNotes,
    staleSeedlings,
  };
}
