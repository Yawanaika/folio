import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDbCache } from "@/server/cache/runtime-cache";
import { getDb, type AppDatabase } from "@/server/db/client";
import {
  category,
  post,
  postLink,
  type ContentVisibility,
  type PostKind,
  type PostMaturity,
} from "@/server/db/schema";
import { redactBlurredUrlsInText } from "@/server/modules/media/blur";
import { createPostsService } from "./service";

export interface PostHoverPreviewDto {
  id: number;
  kind: PostKind;
  maturity: PostMaturity | null;
  title: string;
  slug: string;
  href: string;
  excerpt: string;
  categoryName: string | null;
  wordCount: number;
  readingTime: number;
  publishedAt: string | null;
  visibility: ContentVisibility;
  locked: boolean;
}

export interface KnowledgeGraphNode {
  id: number;
  kind: PostKind;
  maturity: PostMaturity | null;
  title: string;
  slug: string;
  href: string;
  degree: number;
  locked: boolean;
}

export interface KnowledgeGraphEdge {
  source: number;
  target: number;
}

export interface KnowledgeGraphData {
  centerId: number | null;
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
}

function buildPlainExcerpt(summary: string, content: string, maxLen = 135): string {
  const src = summary.trim() || content;
  const plain = src
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]+`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~>-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen).trimEnd()}…`;
}

export function getPublicPostPreview(
  db: AppDatabase,
  rawSlug: string,
): PostHoverPreviewDto | null {
  const slug = rawSlug.trim().toLowerCase();
  if (!slug) return null;
  createPostsService(db).publishDueScheduledPosts();
  return getDbCache(db).getOrCompute(
    ["posts", "taxonomy", "media"],
    `posts:preview:${slug}`,
    () => {
      const row = db
        .select({
          id: post.id,
          kind: post.kind,
          maturity: post.maturity,
          title: post.title,
          slug: post.slug,
          summary: post.summary,
          content: post.content,
          wordCount: post.wordCount,
          readingTime: post.readingTime,
          publishedAt: post.publishedAt,
          visibility: post.visibility,
          categoryName: category.name,
        })
        .from(post)
        .leftJoin(category, eq(post.categoryId, category.id))
        .where(and(eq(post.slug, slug), eq(post.status, "published")))
        .get();

      if (!row) return null;
      const locked = row.visibility !== "public";
      const href =
        row.kind === "note"
          ? `/notes/${row.slug}`
          : row.kind === "page"
            ? `/${row.slug}`
            : `/posts/${row.slug}`;

      return {
        id: row.id,
        kind: row.kind,
        maturity: row.maturity,
        title: row.title,
        slug: row.slug,
        href,
        excerpt: locked
          ? ""
          : buildPlainExcerpt(
              redactBlurredUrlsInText(row.summary, db),
              redactBlurredUrlsInText(row.content, db),
            ),
        categoryName: row.categoryName ?? null,
        wordCount: locked ? 0 : row.wordCount,
        readingTime: locked ? 0 : row.readingTime,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        visibility: row.visibility,
        locked,
      };
    },
  );
}

export function getPublicKnowledgeGraph(
  db: AppDatabase,
  centerSlug?: string,
): KnowledgeGraphData {
  const normCenter = centerSlug?.trim().toLowerCase() || "";
  createPostsService(db).publishDueScheduledPosts();
  return getDbCache(db).getOrCompute(
    ["posts"],
    `posts:graph:${normCenter}`,
    () => {
      const rows = db
        .select({
          id: post.id,
          kind: post.kind,
          maturity: post.maturity,
          title: post.title,
          slug: post.slug,
          visibility: post.visibility,
        })
        .from(post)
        .where(
          and(
            eq(post.status, "published"),
            eq(post.visibility, "public"),
            inArray(post.kind, ["post", "note"]),
          ),
        )
        .orderBy(desc(post.publishedAt), desc(post.id))
        .limit(240)
        .all();

      if (rows.length === 0) {
        return { centerId: null, nodes: [], edges: [] };
      }

      const rowMap = new Map(rows.map((r) => [r.id, r]));
      const ids = rows.map((r) => r.id);

      const rawLinks = db
        .select({
          source: postLink.sourcePostId,
          target: postLink.targetPostId,
        })
        .from(postLink)
        .where(inArray(postLink.sourcePostId, ids))
        .all();

      const validEdges: KnowledgeGraphEdge[] = [];
      const seenEdge = new Set<string>();
      const adj = new Map<number, Set<number>>();

      for (const link of rawLinks) {
        if (link.source === link.target) continue;
        if (!rowMap.has(link.source) || !rowMap.has(link.target)) continue;
        const a = Math.min(link.source, link.target);
        const b = Math.max(link.source, link.target);
        const key = `${a}:${b}`;
        if (!seenEdge.has(key)) {
          seenEdge.add(key);
          validEdges.push({ source: link.source, target: link.target });
        }
        let sa = adj.get(link.source);
        if (!sa) {
          sa = new Set();
          adj.set(link.source, sa);
        }
        sa.add(link.target);
        let sb = adj.get(link.target);
        if (!sb) {
          sb = new Set();
          adj.set(link.target, sb);
        }
        sb.add(link.source);
      }

      const toNode = (r: (typeof rows)[number]): KnowledgeGraphNode => ({
        id: r.id,
        kind: r.kind,
        maturity: r.maturity,
        title: r.title,
        slug: r.slug,
        href: r.kind === "note" ? `/notes/${r.slug}` : `/posts/${r.slug}`,
        degree: adj.get(r.id)?.size ?? 0,
        locked: r.visibility !== "public",
      });

      if (normCenter) {
        const centerRow = rows.find((r) => r.slug === normCenter);
        if (!centerRow) {
          return { centerId: null, nodes: [], edges: [] };
        }
        // Collect 1-hop and 2-hop neighbors around center node (capped at 28 nodes)
        const included = new Set<number>([centerRow.id]);
        const hop1 = adj.get(centerRow.id) ?? new Set<number>();
        for (const n1 of hop1) {
          included.add(n1);
        }
        for (const n1 of hop1) {
          for (const n2 of adj.get(n1) ?? []) {
            if (included.size >= 28) break;
            included.add(n2);
          }
          if (included.size >= 28) break;
        }
        const nodes = [...included]
          .map((id) => rowMap.get(id))
          .filter((r): r is (typeof rows)[number] => Boolean(r))
          .map(toNode);
        const edges = validEdges.filter(
          (e) => included.has(e.source) && included.has(e.target),
        );
        return { centerId: centerRow.id, nodes, edges };
      }

      // Global graph: prioritize connected nodes first, then recent articles (cap 100)
      const sorted = [...rows].sort((a, b) => {
        const da = adj.get(a.id)?.size ?? 0;
        const dbDeg = adj.get(b.id)?.size ?? 0;
        if (dbDeg !== da) return dbDeg - da;
        return b.id - a.id;
      });
      const chosen = sorted.slice(0, 100);
      const chosenSet = new Set(chosen.map((r) => r.id));
      return {
        centerId: null,
        nodes: chosen.map(toNode),
        edges: validEdges.filter(
          (e) => chosenSet.has(e.source) && chosenSet.has(e.target),
        ),
      };
    },
  );
}

export function getPublicPostPreviewFromDefaultDb(slug: string) {
  return getPublicPostPreview(getDb(), slug);
}

export function getPublicKnowledgeGraphFromDefaultDb(centerSlug?: string) {
  return getPublicKnowledgeGraph(getDb(), centerSlug);
}
