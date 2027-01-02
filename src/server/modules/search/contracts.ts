import { z } from "zod";
import { MAX_SEARCH_QUERY_LENGTH } from "@/lib/search-constants";
import type { PostKind, PostMaturity } from "@/server/db/schema";

export type SearchHitKind =
  | PostKind
  | "bookmark"
  | "memo"
  | "project"
  | "anime"
  | "game"
  | "album"
  | "book"
  | "series";

export const searchQuerySchema = z.object({
  q: z
    .string()
    .transform((v) => v.replace(/[\u0000-\u001f\u007f]/g, " ").trim())
    .pipe(
      z
        .string()
        .min(1, "请输入搜索关键词")
        .max(
          MAX_SEARCH_QUERY_LENGTH,
          `搜索关键词不能超过 ${MAX_SEARCH_QUERY_LENGTH} 个字符`,
        ),
    ),
  kind: z
    .enum([
      "article",
      "post",
      "note",
      "bookmark",
      "memo",
      "project",
      "anime",
      "game",
      "album",
      "book",
      "series",
    ])
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type SearchQuery = z.infer<typeof searchQuerySchema>;

export interface SearchHit {
  id: number;
  kind: SearchHitKind;
  maturity: PostMaturity | null;
  title: string;
  slug: string;
  summary: string;
  snippet: string;
  publishedAt: string | null;
  url?: string;
  category?: string;
}

export interface SearchResult {
  query: string;
  strategy: "fts5" | "like";
  total: number;
  items: SearchHit[];
}
