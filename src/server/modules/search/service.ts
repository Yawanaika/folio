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
  snippet: string;
  published_at: number | null;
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
  // SQLite FTS5 trigram requires every token to be at least 3 code points.
  if (tokens.some((token) => [...token].length < 3)) return null;
  return tokens
    .map((token) => `"${token.replace(/"/g, '""')}"`)
    .join(" AND ");
}

function makePlainSnippet(summary: string, content: string, query: string): string {
  const source = summary || content;
  if (!source) return "";
  const lower = source.toLowerCase();
  const idx = lower.indexOf(query.toLowerCase());
  if (idx < 0) return source.slice(0, 140);
  const start = Math.max(0, idx - 40);
  const end = Math.min(source.length, idx + query.length + 80);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < source.length ? "…" : "";
  return `${prefix}${source.slice(start, end)}${suffix}`;
}

export function createSearchService(sqlite: DatabaseConnection) {
  return {
    search(params: SearchQuery): SearchResult {
      const ftsQuery = buildFtsMatchQuery(params.q);
      const kindClause = params.kind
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
            snippet("post_search", 2, '<mark>', '</mark>', '…', 20) AS "snippet",
            p."published_at"
          FROM "post_search"
          INNER JOIN "post" AS p ON p."id" = "post_search"."rowid"
          WHERE "post_search" MATCH ?
            AND p."status" = 'published'
            ${kindClause}
          ORDER BY bm25("post_search", 10.0, 5.0, 1.0) ASC, p."published_at" DESC
          LIMIT ?
        `;
        const args = params.kind
          ? [ftsQuery, params.kind, params.limit]
          : [ftsQuery, params.limit];
        const rows = sqlite.prepare(sql).all(...args) as RawSearchRow[];

        const items: SearchHit[] = rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          maturity: row.maturity,
          title: row.title,
          slug: row.slug,
          summary: row.summary,
          snippet: row.snippet || row.summary,
          publishedAt:
            row.published_at === null
              ? null
              : new Date(row.published_at).toISOString(),
        }));

        return {
          query: params.q,
          strategy: "fts5",
          total: items.length,
          items,
        };
      }

      // Short queries (< 3 chars, e.g. 2 Chinese characters) fall back to parameterized LIKE.
      const pattern = `%${escapeLikePattern(params.q)}%`;
      const sql = `
        SELECT
          p."id",
          p."kind",
          p."maturity",
          p."title",
          p."slug",
          p."summary",
          p."content" AS "snippet",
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
      const args = params.kind
        ? [params.kind, pattern, pattern, pattern, pattern, params.limit]
        : [pattern, pattern, pattern, pattern, params.limit];
      const rows = sqlite.prepare(sql).all(...args) as RawSearchRow[];

      const items: SearchHit[] = rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        maturity: row.maturity,
        title: row.title,
        slug: row.slug,
        summary: row.summary,
        snippet: makePlainSnippet(row.summary, row.snippet, params.q),
        publishedAt:
          row.published_at === null
            ? null
            : new Date(row.published_at).toISOString(),
      }));

      return {
        query: params.q,
        strategy: "like",
        total: items.length,
        items,
      };
    },
  };
}
