import "server-only";
import type { DatabaseConnection } from "@/server/db/open";
import type { PostKind, PostMaturity } from "@/server/db/schema";
import type { SearchHit, SearchQuery, SearchResult } from "./contracts";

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
    .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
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

  const escapedExcerpt = escapeHtml(excerpt);
  if (terms.length === 0) return escapedExcerpt;

  const escapedPattern = terms
    .sort((a, b) => b.length - a.length)
    .map((t) => escapeRegExp(escapeHtml(t)))
    .join("|");
  const highlightRegex = new RegExp(`(${escapedPattern})`, "gi");
  return escapedExcerpt.replace(highlightRegex, "<mark>$1</mark>");
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

/**
 * Splits a query into whitespace-separated terms and quotes each for FTS5
 * trigram matching so punctuation cannot inject FTS syntax errors.
 */
function buildFtsMatchQuery(query: string): string | null {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return null;
  if (tokens.some((token) => [...token].length < 3)) return null;
  return tokens
    .map((token) => `"${token.replace(/"/g, '""')}"`)
    .join(" AND ");
}

export function createSearchService(sqlite: DatabaseConnection) {
  function searchPosts(
    q: string,
    ftsQuery: string | null,
    kind: "post" | "note" | undefined,
    limit: number,
  ): SearchHit[] {
    const kindClause = kind
      ? `AND p."kind" = ?`
      : `AND p."kind" IN ('post', 'note')`;

    if (ftsQuery) {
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
          ${kindClause}
        ORDER BY bm25("post_search", 10.0, 5.0, 1.0) ASC, p."published_at" DESC
        LIMIT ?
      `;
      const args = kind ? [ftsQuery, kind, limit] : [ftsQuery, limit];
      const rows = sqlite.prepare(sql).all(...args) as RawSearchRow[];
      return rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        maturity: row.maturity,
        title: row.title,
        slug: row.slug,
        summary: row.summary,
        snippet: buildHighlightedSnippet(row.summary, row.content, q),
        publishedAt:
          row.published_at === null
            ? null
            : new Date(row.published_at).toISOString(),
      }));
    }

    const pattern = `%${escapeLikePattern(q)}%`;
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
        ${kindClause}
        AND (
          p."title" LIKE ? ESCAPE '\\'
          OR p."summary" LIKE ? ESCAPE '\\'
          OR p."content" LIKE ? ESCAPE '\\'
        )
      ORDER BY
        CASE WHEN p."title" LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END ASC,
        p."published_at" DESC
      LIMIT ?
    `;
    const args = kind
      ? [kind, pattern, pattern, pattern, pattern, limit]
      : [pattern, pattern, pattern, pattern, limit];
    const rows = sqlite.prepare(sql).all(...args) as RawSearchRow[];
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      maturity: row.maturity,
      title: row.title,
      slug: row.slug,
      summary: row.summary,
      snippet: buildHighlightedSnippet(row.summary, row.content, q),
      publishedAt:
        row.published_at === null
          ? null
          : new Date(row.published_at).toISOString(),
    }));
  }

  function searchBookmarks(
    q: string,
    ftsQuery: string | null,
    limit: number,
  ): SearchHit[] {
    if (ftsQuery) {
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
      const rows = sqlite
        .prepare(sql)
        .all(ftsQuery, limit) as RawBookmarkSearchRow[];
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

    const pattern = `%${escapeLikePattern(q)}%`;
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
        AND (
          b."title" LIKE ? ESCAPE '\\'
          OR b."description" LIKE ? ESCAPE '\\'
          OR b."category" LIKE ? ESCAPE '\\'
          OR b."tags" LIKE ? ESCAPE '\\'
          OR b."url" LIKE ? ESCAPE '\\'
        )
      ORDER BY
        CASE WHEN b."title" LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END ASC,
        b."is_featured" DESC,
        b."sort_order" ASC
      LIMIT ?
    `;
    const rows = sqlite
      .prepare(sql)
      .all(pattern, pattern, pattern, pattern, pattern, pattern, limit) as RawBookmarkSearchRow[];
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

  return {
    search(params: SearchQuery): SearchResult {
      const ftsQuery = buildFtsMatchQuery(params.q);
      const strategy: "fts5" | "like" = ftsQuery ? "fts5" : "like";

      if (params.kind === "bookmark") {
        const items = searchBookmarks(params.q, ftsQuery, params.limit);
        return {
          query: params.q,
          strategy,
          total: items.length,
          items,
        };
      }

      if (params.kind === "article") {
        const items = searchPosts(params.q, ftsQuery, undefined, params.limit);
        return {
          query: params.q,
          strategy,
          total: items.length,
          items,
        };
      }

      if (params.kind === "post" || params.kind === "note") {
        const items = searchPosts(params.q, ftsQuery, params.kind, params.limit);
        return {
          query: params.q,
          strategy,
          total: items.length,
          items,
        };
      }

      const postHits = searchPosts(params.q, ftsQuery, undefined, params.limit);
      const bookmarkHits = searchBookmarks(
        params.q,
        ftsQuery,
        Math.max(5, Math.min(params.limit, 15)),
      );
      const merged = [...postHits, ...bookmarkHits].slice(0, params.limit);

      return {
        query: params.q,
        strategy,
        total: merged.length,
        items: merged,
      };
    },
  };
}
