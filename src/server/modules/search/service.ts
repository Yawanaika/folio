import "server-only";
import { escapeLikePattern } from "@/server/db/errors";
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

  const escapedExcerpt = escapeHtml(excerpt);
  if (terms.length === 0) return escapedExcerpt;

  const escapedPattern = terms
    .sort((a, b) => b.length - a.length)
    .map((t) => escapeRegExp(escapeHtml(t)))
    .join("|");
  const highlightRegex = new RegExp(`(${escapedPattern})`, "gi");
  return escapedExcerpt.replace(highlightRegex, "<mark>$1</mark>");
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
        const rows = sqlite
          .prepare(sql)
          .all(ftsQuery, limit) as RawBookmarkSearchRow[];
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

  return {
    search(params: SearchQuery): SearchResult {
      const cleanQ = sanitizeSearchText(params.q);
      const ftsQuery = buildFtsMatchQuery(cleanQ);
      const strategy: "fts5" | "like" = ftsQuery ? "fts5" : "like";

      if (params.kind === "bookmark") {
        const items = searchBookmarks(cleanQ, ftsQuery, params.limit);
        return {
          query: cleanQ,
          strategy,
          total: items.length,
          items,
        };
      }

      if (params.kind === "article") {
        const items = searchPosts(cleanQ, ftsQuery, undefined, params.limit);
        return {
          query: cleanQ,
          strategy,
          total: items.length,
          items,
        };
      }

      if (params.kind === "post" || params.kind === "note") {
        const items = searchPosts(cleanQ, ftsQuery, params.kind, params.limit);
        return {
          query: cleanQ,
          strategy,
          total: items.length,
          items,
        };
      }

      const postHits = searchPosts(cleanQ, ftsQuery, undefined, params.limit);
      const remaining = Math.max(0, params.limit - postHits.length);
      const bookmarkHits =
        remaining > 0
          ? searchBookmarks(cleanQ, ftsQuery, Math.min(remaining, 15))
          : [];
      const merged = [...postHits, ...bookmarkHits].slice(0, params.limit);

      return {
        query: cleanQ,
        strategy,
        total: merged.length,
        items: merged,
      };
    },
  };
}
