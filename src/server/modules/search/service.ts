import "server-only";
import {
  getDbCacheForSqlite,
  type DbRuntimeCache,
} from "@/server/cache/runtime-cache";
import { createDb } from "@/server/db/client";
import { escapeLikePattern } from "@/server/db/errors";
import type { DatabaseConnection } from "@/server/db/open";
import type { PostKind, PostMaturity } from "@/server/db/schema";
import { redactBlurredUrlsInText } from "@/server/modules/media/blur";
import { createPostsService } from "@/server/modules/posts/service";
import type { SearchHit, SearchQuery, SearchResult } from "./contracts";

interface IsolatedSearchCacheEntry {
  value: SearchResult;
  versionTag: string;
  expiresAt: number;
}

const SEARCH_CACHE_MAX_ENTRIES = 120;
const SEARCH_CACHE_TTL_MS = 60_000;
const isolatedSearchCaches = new WeakMap<
  DbRuntimeCache,
  Map<string, IsolatedSearchCacheEntry>
>();

function getIsolatedSearchCache(
  cache: DbRuntimeCache,
): Map<string, IsolatedSearchCacheEntry> {
  let map = isolatedSearchCaches.get(cache);
  if (!map) {
    map = new Map<string, IsolatedSearchCacheEntry>();
    isolatedSearchCaches.set(cache, map);
  }
  return map;
}

interface RawSearchRow {
  id: number;
  kind: PostKind;
  maturity: PostMaturity | null;
  title: string;
  slug: string;
  summary: string;
  content: string;
  published_at: number | null;
}

interface RawBookmarkSearchRow {
  id: number;
  title: string;
  url: string;
  description: string;
  category: string;
  tags: string;
  created_at: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripMarkdownToPlainText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[\[[^\]|]+\|([^\]]+)]]/g, "$1")
    .replace(/\[\[([^\]]+)]]/g, "$1")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/[*_`~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts a clean plain-text excerpt around the first matched term and wraps
 * matched terms in `<mark>` after full HTML escaping (XSS-safe).
 */
function buildHighlightedSnippet(
  summary: string,
  content: string,
  query: string,
): string {
  const plainContent = stripMarkdownToPlainText(content);
  const plainSummary = stripMarkdownToPlainText(summary);
  const source = plainContent || plainSummary;
  if (!source) return "";

  const terms = [
    ...new Set(
      query
        .trim()
        .split(/\s+/)
        .filter((t) => t.length > 0),
    ),
  ];

  const lowerSource = source.toLowerCase();
  let firstMatchIndex = -1;
  let firstMatchLen = 0;

  for (const term of terms) {
    const idx = lowerSource.indexOf(term.toLowerCase());
    if (idx >= 0 && (firstMatchIndex === -1 || idx < firstMatchIndex)) {
      firstMatchIndex = idx;
      firstMatchLen = term.length;
    }
  }

  let excerpt: string;
  if (firstMatchIndex < 0) {
    excerpt = (plainSummary || source).slice(0, 140);
    if ((plainSummary || source).length > 140) excerpt += "…";
  } else {
    const start = Math.max(0, firstMatchIndex - 42);
    const end = Math.min(source.length, firstMatchIndex + firstMatchLen + 96);
    const prefix = start > 0 ? "…" : "";
    const suffix = end < source.length ? "…" : "";
    excerpt = `${prefix}${source.slice(start, end)}${suffix}`;
  }

  if (terms.length === 0) return escapeHtml(excerpt);

  const pattern = [...terms]
    .sort((a, b) => b.length - a.length)
    .map((t) => escapeRegExp(t))
    .join("|");
  const highlightRegex = new RegExp(pattern, "gi");
  let highlighted = "";
  let lastIndex = 0;
  for (const match of excerpt.matchAll(highlightRegex)) {
    const idx = match.index ?? 0;
    const text = match[0];
    if (!text) continue;
    if (idx > lastIndex) {
      highlighted += escapeHtml(excerpt.slice(lastIndex, idx));
    }
    highlighted += `<mark>${escapeHtml(text)}</mark>`;
    lastIndex = idx + text.length;
  }
  if (lastIndex < excerpt.length) {
    highlighted += escapeHtml(excerpt.slice(lastIndex));
  }
  return highlighted;
}

function sanitizeSearchText(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
}

/**
 * Splits a query into whitespace-separated terms and quotes each for FTS5
 * trigram matching so punctuation cannot inject FTS syntax errors.
 */
function buildFtsMatchQuery(query: string): string | null {
  const tokens = sanitizeSearchText(query)
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return null;
  if (tokens.some((token) => [...token].length < 3)) return null;
  return tokens
    .map((token) => `"${token.replace(/"/g, '""')}"`)
    .join(" AND ");
}

function splitLikeTokens(query: string): string[] {
  const tokens = sanitizeSearchText(query)
    .split(/\s+/)
    .filter((token) => token.length > 0);
  return tokens.slice(0, 8);
}

export function createSearchService(sqlite: DatabaseConnection) {
  const db = createDb(sqlite);
  const cache = getDbCacheForSqlite(sqlite);

  function ensureDuePostsPromoted(): void {
    cache.syncExternalWrites();
    if (cache.nextScheduledAt === null) return;
    if (
      typeof cache.nextScheduledAt === "number" &&
      Date.now() < cache.nextScheduledAt
    ) {
      return;
    }
    try {
      createPostsService(createDb(sqlite)).publishDueScheduledPosts();
    } catch {
      // Ignore promotion errors in read-only or restricted contexts.
    }
  }

  function searchPosts(
    q: string,
    ftsQuery: string | null,
    kind: "post" | "note" | undefined,
    limit: number,
  ): SearchHit[] {
    ensureDuePostsPromoted();

    const kindClause = kind
      ? `AND p."kind" = ?`
      : `AND p."kind" IN ('post', 'note')`;

    if (ftsQuery) {
      try {
        const sql = `
          SELECT
            p."id",
            p."kind",
            p."maturity",
            p."title",
            p."slug",
            p."summary",
            p."content",
            p."published_at"
          FROM "post_search"
          INNER JOIN "post" AS p ON p."id" = "post_search"."rowid"
          WHERE "post_search" MATCH ?
            AND p."status" = 'published'
            AND p."visibility" = 'public'
            ${kindClause}
          ORDER BY bm25("post_search", 10.0, 5.0, 1.0) ASC, p."published_at" DESC
          LIMIT ?
        `;
        const args = kind ? [ftsQuery, kind, limit] : [ftsQuery, limit];
        return queryPostRows(sql, args, q);
      } catch {
        // Gracefully degrade to LIKE if FTS5 rejects an unexpected token pattern.
      }
    }

    const tokens = splitLikeTokens(q);
    if (tokens.length === 0) return [];
    const tokenClauses = tokens.map(
      () =>
        `(p."title" LIKE ? ESCAPE '\\' OR p."summary" LIKE ? ESCAPE '\\' OR p."content" LIKE ? ESCAPE '\\')`,
    );
    const tokenArgs = tokens.flatMap((token) => {
      const pattern = `%${escapeLikePattern(token)}%`;
      return [pattern, pattern, pattern];
    });
    const firstPattern = `%${escapeLikePattern(tokens[0]!)}%`;

    const sql = `
      SELECT
        p."id",
        p."kind",
        p."maturity",
        p."title",
        p."slug",
        p."summary",
        p."content",
        p."published_at"
      FROM "post" AS p
      WHERE p."status" = 'published'
        AND p."visibility" = 'public'
        ${kindClause}
        AND ${tokenClauses.join(" AND ")}
      ORDER BY
        CASE WHEN p."title" LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END ASC,
        p."published_at" DESC
      LIMIT ?
    `;
    const args = kind
      ? [kind, ...tokenArgs, firstPattern, limit]
      : [...tokenArgs, firstPattern, limit];
    return queryPostRows(sql, args, q);
  }

  function queryPostRows(
    sql: string,
    args: unknown[],
    q: string,
  ): SearchHit[] {
    const stmt = cache.prepareCached(sql) ?? sqlite.prepare(sql);
    const rows = stmt.all(...args) as RawSearchRow[];
    return rows.map((row) => {
      const safeSummary = redactBlurredUrlsInText(row.summary, db);
      const safeContent = redactBlurredUrlsInText(row.content, db);
      return {
        id: row.id,
        kind: row.kind,
        maturity: row.maturity,
        title: row.title,
        slug: row.slug,
        summary: safeSummary,
        snippet: buildHighlightedSnippet(safeSummary, safeContent, q),
        publishedAt:
          row.published_at === null
            ? null
            : new Date(row.published_at).toISOString(),
      };
    });
  }

  function mapBookmarkRows(
    rows: RawBookmarkSearchRow[],
    q: string,
  ): SearchHit[] {
    return rows.map((row) => ({
      id: row.id,
      kind: "bookmark",
      maturity: null,
      title: row.title,
      slug: `bookmark-${row.id}`,
      summary: row.description,
      snippet: buildHighlightedSnippet(
        row.description,
        [row.description, row.tags, row.url].filter(Boolean).join(" · "),
        q,
      ),
      publishedAt: new Date(row.created_at).toISOString(),
      url: row.url,
      category: row.category,
    }));
  }

  function searchBookmarks(
    q: string,
    ftsQuery: string | null,
    limit: number,
  ): SearchHit[] {
    if (ftsQuery) {
      try {
        const sql = `
          SELECT
            b."id",
            b."title",
            b."url",
            b."description",
            b."category",
            b."tags",
            b."created_at"
          FROM "bookmark_search"
          INNER JOIN "bookmark" AS b ON b."id" = "bookmark_search"."rowid"
          WHERE "bookmark_search" MATCH ?
            AND b."is_visible" = 1
          ORDER BY bm25("bookmark_search", 10.0, 5.0, 3.0, 3.0, 1.0) ASC, b."is_featured" DESC, b."sort_order" ASC
          LIMIT ?
        `;
        const stmt = cache.prepareCached(sql) ?? sqlite.prepare(sql);
        const rows = stmt.all(ftsQuery, limit) as RawBookmarkSearchRow[];
        return mapBookmarkRows(rows, q);
      } catch {
        // Fall through to LIKE fallback on FTS5 parser errors.
      }
    }

    const tokens = splitLikeTokens(q);
    if (tokens.length === 0) return [];
    const tokenClauses = tokens.map(
      () =>
        `(b."title" LIKE ? ESCAPE '\\' OR b."description" LIKE ? ESCAPE '\\' OR b."category" LIKE ? ESCAPE '\\' OR b."tags" LIKE ? ESCAPE '\\' OR b."url" LIKE ? ESCAPE '\\')`,
    );
    const tokenArgs = tokens.flatMap((token) => {
      const pattern = `%${escapeLikePattern(token)}%`;
      return [pattern, pattern, pattern, pattern, pattern];
    });
    const firstPattern = `%${escapeLikePattern(tokens[0]!)}%`;

    const sql = `
      SELECT
        b."id",
        b."title",
        b."url",
        b."description",
        b."category",
        b."tags",
        b."created_at"
      FROM "bookmark" AS b
      WHERE b."is_visible" = 1
        AND ${tokenClauses.join(" AND ")}
      ORDER BY
        CASE WHEN b."title" LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END ASC,
        b."is_featured" DESC,
        b."sort_order" ASC
      LIMIT ?
    `;
    const rows = sqlite
      .prepare(sql)
      .all(...tokenArgs, firstPattern, limit) as RawBookmarkSearchRow[];
    return mapBookmarkRows(rows, q);
  }

  function searchMemos(q: string, limit: number): SearchHit[] {
    const tokens = splitLikeTokens(q);
    if (tokens.length === 0 || limit <= 0) return [];
    try {
      const clauses = tokens.map(
        () => `(m."content" LIKE ? ESCAPE '\\' OR m."tags" LIKE ? ESCAPE '\\')`,
      );
      const args = tokens.flatMap((token) => {
        const p = `%${escapeLikePattern(token)}%`;
        return [p, p];
      });
      const rows = sqlite
        .prepare(
          `SELECT m."id", m."content", m."created_at"
           FROM "memo" AS m
           WHERE m."is_public" = 1 AND m."visibility" = 'public' AND ${clauses.join(" AND ")}
           ORDER BY m."is_pinned" DESC, m."created_at" DESC
           LIMIT ?`,
        )
        .all(...args, limit) as Array<{
        id: number;
        content: string;
        created_at: number;
      }>;
      return rows.map((row) => {
        const safeContent = redactBlurredUrlsInText(row.content, db);
        const plain = stripMarkdownToPlainText(safeContent);
        const title = plain.slice(0, 48) + (plain.length > 48 ? "…" : "");
        return {
          id: row.id,
          kind: "memo",
          maturity: null,
          title: title || `碎碎念 #${row.id}`,
          slug: `memo-${row.id}`,
          summary: plain.slice(0, 140),
          snippet: buildHighlightedSnippet("", safeContent, q),
          publishedAt: new Date(row.created_at).toISOString(),
          url: `/memos/${row.id}`,
          category: "碎碎念",
        };
      });
    } catch {
      return [];
    }
  }

  function searchProjects(q: string, limit: number): SearchHit[] {
    const tokens = splitLikeTokens(q);
    if (tokens.length === 0 || limit <= 0) return [];
    try {
      const clauses = tokens.map(
        () =>
          `(p."title" LIKE ? ESCAPE '\\' OR p."tagline" LIKE ? ESCAPE '\\' OR p."description" LIKE ? ESCAPE '\\' OR p."tech_stack" LIKE ? ESCAPE '\\')`,
      );
      const args = tokens.flatMap((token) => {
        const p = `%${escapeLikePattern(token)}%`;
        return [p, p, p, p];
      });
      const rows = sqlite
        .prepare(
          `SELECT p."id", p."title", p."slug", p."tagline", p."description", p."tech_stack", p."updated_at"
           FROM "project" AS p
           WHERE p."is_visible" = 1 AND ${clauses.join(" AND ")}
           ORDER BY p."is_featured" DESC, p."sort_order" ASC, p."id" DESC
           LIMIT ?`,
        )
        .all(...args, limit) as Array<{
        id: number;
        title: string;
        slug: string;
        tagline: string;
        description: string;
        tech_stack: string;
        updated_at: number;
      }>;
      return rows.map((row) => ({
        id: row.id,
        kind: "project",
        maturity: null,
        title: row.title,
        slug: row.slug,
        summary: row.tagline || row.description,
        snippet: buildHighlightedSnippet(
          row.tagline,
          `${row.description} ${row.tech_stack}`,
          q,
        ),
        publishedAt: new Date(row.updated_at).toISOString(),
        url: "/projects",
        category: row.tech_stack || "项目",
      }));
    } catch {
      return [];
    }
  }

  function searchAnime(q: string, limit: number): SearchHit[] {
    const tokens = splitLikeTokens(q);
    if (tokens.length === 0 || limit <= 0) return [];
    try {
      const clauses = tokens.map(
        () =>
          `(a."name" LIKE ? ESCAPE '\\' OR a."name_cn" LIKE ? ESCAPE '\\' OR a."short_summary" LIKE ? ESCAPE '\\' OR a."custom_note" LIKE ? ESCAPE '\\' OR a."user_tags_json" LIKE ? ESCAPE '\\')`,
      );
      const args = tokens.flatMap((token) => {
        const p = `%${escapeLikePattern(token)}%`;
        return [p, p, p, p, p];
      });
      const rows = sqlite
        .prepare(
          `SELECT a."subject_id", a."name", a."name_cn", a."short_summary", a."custom_note", a."status", a."updated_at"
           FROM "anime_item" AS a
           WHERE a."hidden" = 0 AND a."is_private" = 0 AND ${clauses.join(" AND ")}
           ORDER BY a."pinned" DESC, a."updated_at" DESC
           LIMIT ?`,
        )
        .all(...args, limit) as Array<{
        subject_id: number;
        name: string;
        name_cn: string;
        short_summary: string;
        custom_note: string;
        status: string;
        updated_at: number;
      }>;
      return rows.map((row) => ({
        id: row.subject_id,
        kind: "anime",
        maturity: null,
        title: row.name_cn || row.name,
        slug: String(row.subject_id),
        summary: row.custom_note || row.short_summary,
        snippet: buildHighlightedSnippet(
          row.custom_note,
          `${row.name} ${row.short_summary}`,
          q,
        ),
        publishedAt: new Date(row.updated_at).toISOString(),
        url: "/anime",
        category: "动漫藏馆",
      }));
    } catch {
      return [];
    }
  }

  function searchAlbums(q: string, limit: number): SearchHit[] {
    const tokens = splitLikeTokens(q);
    if (tokens.length === 0 || limit <= 0) return [];
    try {
      const clauses = tokens.map(
        () => `(a."title" LIKE ? ESCAPE '\\' OR a."description" LIKE ? ESCAPE '\\')`,
      );
      const args = tokens.flatMap((token) => {
        const p = `%${escapeLikePattern(token)}%`;
        return [p, p];
      });
      const rows = sqlite
        .prepare(
          `SELECT a."id", a."title", a."slug", a."description", a."updated_at"
           FROM "album" AS a
           WHERE a."is_public" = 1 AND a."visibility" = 'public' AND ${clauses.join(" AND ")}
           ORDER BY a."sort_order" ASC, a."id" DESC
           LIMIT ?`,
        )
        .all(...args, limit) as Array<{
        id: number;
        title: string;
        slug: string;
        description: string;
        updated_at: number;
      }>;
      return rows.map((row) => ({
        id: row.id,
        kind: "album",
        maturity: null,
        title: row.title,
        slug: row.slug,
        summary: row.description,
        snippet: buildHighlightedSnippet(row.description, row.title, q),
        publishedAt: new Date(row.updated_at).toISOString(),
        url: `/photos/${encodeURIComponent(row.slug)}`,
        category: "相册",
      }));
    } catch {
      return [];
    }
  }

  function getCachedSteamGamesPool(): Array<{
    appid: number;
    name: string;
    nameLower: string;
    playtimeHours?: number;
    summaryOverride?: string;
  }> {
    return cache.getOrCompute(["games"], "search:steamGamesPool", () => {
      try {
        const stmt =
          cache.prepareCached(
            `SELECT "value_json" FROM "site_setting" WHERE "key" = ?`,
          ) ??
          sqlite.prepare(
            `SELECT "value_json" FROM "site_setting" WHERE "key" = ?`,
          );
        const out: Array<{
          appid: number;
          name: string;
          nameLower: string;
          playtimeHours?: number;
          summaryOverride?: string;
        }> = [];
        const seenSteamIds = new Set<number>();

        // Primary key written by games/service.ts ("private.gamesSteamCache"),
        // with legacy fallback ("private.games.steam_cache").
        for (const key of [
          "private.gamesSteamCache",
          "private.games.steam_cache",
        ]) {
          const row = stmt.get(key) as { value_json?: string } | undefined;
          if (!row?.value_json) continue;
          const parsed = JSON.parse(row.value_json) as {
            snapshot?: {
              topPlayed?: Array<{
                appId?: number;
                appid?: number;
                name?: string;
                playtimeForeverMinutes?: number;
                playtimeHours?: number;
              }>;
              recentGames?: Array<{
                appId?: number;
                appid?: number;
                name?: string;
                playtimeForeverMinutes?: number;
                playtimeHours?: number;
              }>;
            };
          };
          for (const g of [
            ...(parsed.snapshot?.recentGames ?? []),
            ...(parsed.snapshot?.topPlayed ?? []),
          ]) {
            const id =
              typeof g?.appId === "number"
                ? g.appId
                : typeof g?.appid === "number"
                  ? g.appid
                  : null;
            if (id === null || seenSteamIds.has(id) || !g?.name) continue;
            seenSteamIds.add(id);
            const hours =
              typeof g.playtimeHours === "number"
                ? g.playtimeHours
                : typeof g.playtimeForeverMinutes === "number" &&
                    g.playtimeForeverMinutes > 0
                  ? g.playtimeForeverMinutes / 60
                  : undefined;
            out.push({
              appid: id,
              name: g.name,
              nameLower: g.name.toLowerCase(),
              playtimeHours: hours,
            });
          }
        }

        // Also index visible custom games configured in `site.games`
        const cfgRow = stmt.get("site.games") as
          | { value_json?: string }
          | undefined;
        if (cfgRow?.value_json) {
          const cfg = JSON.parse(cfgRow.value_json) as {
            games?: Array<{
              title?: string;
              platformLabel?: string;
              note?: string;
              visible?: boolean;
            }>;
          };
          let customIdx = 1;
          for (const g of cfg.games ?? []) {
            if (!g || g.visible === false || !g.title?.trim()) continue;
            out.push({
              appid: -customIdx++,
              name: g.title.trim(),
              nameLower: g.title.trim().toLowerCase(),
              summaryOverride: [g.platformLabel, g.note]
                .filter(Boolean)
                .join(" · "),
            });
          }
        }

        return out;
      } catch {
        return [];
      }
    });
  }

  function searchBooks(q: string, limit: number): SearchHit[] {
    const tokens = splitLikeTokens(q);
    if (tokens.length === 0 || limit <= 0) return [];
    try {
      const clauses = tokens.map(
        () =>
          `(b."title" LIKE ? ESCAPE '\\' OR b."author" LIKE ? ESCAPE '\\' OR b."category" LIKE ? ESCAPE '\\' OR b."review" LIKE ? ESCAPE '\\' OR b."quote" LIKE ? ESCAPE '\\')`,
      );
      const args = tokens.flatMap((token) => {
        const p = `%${escapeLikePattern(token)}%`;
        return [p, p, p, p, p];
      });
      const rows = sqlite
        .prepare(
          `SELECT b."id", b."title", b."author", b."category", b."review", b."quote", b."updated_at"
           FROM "book" AS b
           WHERE b."is_visible" = 1 AND ${clauses.join(" AND ")}
           ORDER BY b."is_pinned" DESC, b."sort_order" ASC, b."id" DESC
           LIMIT ?`,
        )
        .all(...args, limit) as Array<{
        id: number;
        title: string;
        author: string;
        category: string;
        review: string;
        quote: string;
        updated_at: number;
      }>;
      return rows.map((row) => {
        const descText = [row.author, row.review || row.quote]
          .filter(Boolean)
          .join(" · ");
        return {
          id: row.id,
          kind: "book",
          maturity: null,
          title: row.title,
          slug: String(row.id),
          summary: descText,
          snippet: buildHighlightedSnippet(descText, row.title, q),
          publishedAt: new Date(row.updated_at).toISOString(),
          url: "/books",
          category: row.category || "书单",
        };
      });
    } catch {
      return [];
    }
  }

  function searchSeries(q: string, limit: number): SearchHit[] {
    const tokens = splitLikeTokens(q);
    if (tokens.length === 0 || limit <= 0) return [];
    try {
      const clauses = tokens.map(
        () =>
          `(s."title" LIKE ? ESCAPE '\\' OR s."slug" LIKE ? ESCAPE '\\' OR s."description" LIKE ? ESCAPE '\\')`,
      );
      const args = tokens.flatMap((token) => {
        const p = `%${escapeLikePattern(token)}%`;
        return [p, p, p];
      });
      const rows = sqlite
        .prepare(
          `SELECT s."id", s."title", s."slug", s."description", s."updated_at"
           FROM "series" AS s
           WHERE s."is_visible" = 1 AND ${clauses.join(" AND ")}
           ORDER BY s."sort_order" ASC, s."id" DESC
           LIMIT ?`,
        )
        .all(...args, limit) as Array<{
        id: number;
        title: string;
        slug: string;
        description: string;
        updated_at: number;
      }>;
      return rows.map((row) => ({
        id: row.id,
        kind: "series",
        maturity: null,
        title: row.title,
        slug: row.slug,
        summary: row.description,
        snippet: buildHighlightedSnippet(row.description, row.title, q),
        publishedAt: new Date(row.updated_at).toISOString(),
        url: `/series/${encodeURIComponent(row.slug)}`,
        category: "专栏",
      }));
    } catch {
      return [];
    }
  }

  function searchGames(q: string, limit: number): SearchHit[] {
    const tokens = splitLikeTokens(q).map((t) => t.toLowerCase());
    if (tokens.length === 0 || limit <= 0) return [];
    const pool = getCachedSteamGamesPool();
    const matched = pool
      .filter((g) => tokens.every((tok) => g.nameLower.includes(tok)))
      .slice(0, limit);
    return matched.map((g) => ({
      id: g.appid,
      kind: "game",
      maturity: null,
      title: g.name,
      slug: String(g.appid),
      summary:
        g.summaryOverride ||
        (typeof g.playtimeHours === "number"
          ? `Steam 累计游玩 ${g.playtimeHours.toFixed(1)} 小时`
          : "Steam 游戏档案"),
      snippet: buildHighlightedSnippet(g.name, g.name, q),
      publishedAt: null,
      url: "/games",
      category: "游戏档案",
    }));
  }

  return {
    search(params: SearchQuery): SearchResult {
      const cleanQ = sanitizeSearchText(params.q);
      ensureDuePostsPromoted();

      const domains =
        params.kind === "bookmark"
          ? (["bookmarks"] as const)
          : params.kind === "memo"
            ? (["memos", "media"] as const)
            : params.kind === "project"
              ? (["projects"] as const)
              : params.kind === "anime"
                ? (["anime"] as const)
                : params.kind === "album"
                  ? (["albums"] as const)
                  : params.kind === "game"
                    ? (["games"] as const)
                    : params.kind === "book"
                      ? (["books"] as const)
                      : params.kind === "series"
                        ? (["series"] as const)
                        : params.kind === "article" ||
                            params.kind === "post" ||
                            params.kind === "note"
                          ? (["posts", "media"] as const)
                          : ([
                              "posts",
                              "bookmarks",
                              "memos",
                              "projects",
                              "anime",
                              "albums",
                              "games",
                              "books",
                              "series",
                              "media",
                            ] as const);

      const cacheKey = `search:${params.kind ?? "all"}:${params.limit}:${cleanQ}`;
      const now = Date.now();
      const versionTag = cache.getVersionTag(domains);
      const searchCache = getIsolatedSearchCache(cache);
      const cached = searchCache.get(cacheKey);
      if (
        cached &&
        cached.versionTag === versionTag &&
        cached.expiresAt > now
      ) {
        searchCache.delete(cacheKey);
        searchCache.set(cacheKey, cached);
        return cached.value;
      }
      if (cached) {
        searchCache.delete(cacheKey);
      }

      const computeSearch = (): SearchResult => {
        const ftsQuery = buildFtsMatchQuery(cleanQ);
        const strategy: "fts5" | "like" = ftsQuery ? "fts5" : "like";

        if (params.kind === "bookmark") {
          const items = searchBookmarks(cleanQ, ftsQuery, params.limit);
          return { query: cleanQ, strategy, total: items.length, items };
        }

        if (params.kind === "memo") {
          const items = searchMemos(cleanQ, params.limit);
          return { query: cleanQ, strategy: "like", total: items.length, items };
        }

        if (params.kind === "project") {
          const items = searchProjects(cleanQ, params.limit);
          return { query: cleanQ, strategy: "like", total: items.length, items };
        }

        if (params.kind === "anime") {
          const items = searchAnime(cleanQ, params.limit);
          return { query: cleanQ, strategy: "like", total: items.length, items };
        }

        if (params.kind === "album") {
          const items = searchAlbums(cleanQ, params.limit);
          return { query: cleanQ, strategy: "like", total: items.length, items };
        }

        if (params.kind === "game") {
          const items = searchGames(cleanQ, params.limit);
          return { query: cleanQ, strategy: "like", total: items.length, items };
        }

        if (params.kind === "book") {
          const items = searchBooks(cleanQ, params.limit);
          return { query: cleanQ, strategy: "like", total: items.length, items };
        }

        if (params.kind === "series") {
          const items = searchSeries(cleanQ, params.limit);
          return { query: cleanQ, strategy: "like", total: items.length, items };
        }

        if (params.kind === "article") {
          const items = searchPosts(cleanQ, ftsQuery, undefined, params.limit);
          return { query: cleanQ, strategy, total: items.length, items };
        }

        if (params.kind === "post" || params.kind === "note") {
          const items = searchPosts(
            cleanQ,
            ftsQuery,
            params.kind,
            params.limit,
          );
          return { query: cleanQ, strategy, total: items.length, items };
        }

        const postHits = searchPosts(cleanQ, ftsQuery, undefined, params.limit);
        let remaining = Math.max(0, params.limit - postHits.length);
        const bookmarkHits =
          remaining > 0
            ? searchBookmarks(cleanQ, ftsQuery, Math.min(remaining, 10))
            : [];
        remaining = Math.max(0, remaining - bookmarkHits.length);
        const memoHits =
          remaining > 0 ? searchMemos(cleanQ, Math.min(remaining, 8)) : [];
        remaining = Math.max(0, remaining - memoHits.length);
        const projectHits =
          remaining > 0 ? searchProjects(cleanQ, Math.min(remaining, 6)) : [];
        remaining = Math.max(0, remaining - projectHits.length);
        const animeHits =
          remaining > 0 ? searchAnime(cleanQ, Math.min(remaining, 6)) : [];
        remaining = Math.max(0, remaining - animeHits.length);
        const albumHits =
          remaining > 0 ? searchAlbums(cleanQ, Math.min(remaining, 4)) : [];
        remaining = Math.max(0, remaining - albumHits.length);
        const bookHits =
          remaining > 0 ? searchBooks(cleanQ, Math.min(remaining, 4)) : [];
        remaining = Math.max(0, remaining - bookHits.length);
        const seriesHits =
          remaining > 0 ? searchSeries(cleanQ, Math.min(remaining, 4)) : [];
        remaining = Math.max(0, remaining - seriesHits.length);
        const gameHits =
          remaining > 0 ? searchGames(cleanQ, Math.min(remaining, 4)) : [];

        const merged = [
          ...postHits,
          ...bookmarkHits,
          ...memoHits,
          ...projectHits,
          ...animeHits,
          ...albumHits,
          ...bookHits,
          ...seriesHits,
          ...gameHits,
        ].slice(0, params.limit);

        return {
          query: cleanQ,
          strategy,
          total: merged.length,
          items: merged,
        };
      };

      const computed = computeSearch();
      while (searchCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
        const oldestKey = searchCache.keys().next().value;
        if (oldestKey === undefined) break;
        searchCache.delete(oldestKey);
      }
      searchCache.set(cacheKey, {
        value: computed,
        versionTag,
        expiresAt: now + SEARCH_CACHE_TTL_MS,
      });
      return computed;
    },
  };
}
