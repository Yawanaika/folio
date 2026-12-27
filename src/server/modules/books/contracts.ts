import { z } from "zod";
import { BOOK_STATUSES, type BookStatusKey } from "@/lib/books-meta";

export const bookStatusSchema = z.enum(BOOK_STATUSES);

function isSafeOptionalUrl(value: string): boolean {
  if (value === "") return true;
  if (/[\r\n\0]/.test(value)) return false;
  if (value.startsWith("/")) {
    return !value.startsWith("//") && !value.startsWith("/\\");
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

const optionalUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(isSafeOptionalUrl, "地址必须为合法的站内路径或 http(s):// 地址");

export const createBookInput = z.object({
  title: z.string().trim().min(1, "书名不能为空").max(160),
  author: z.string().trim().max(120).default(""),
  isbn: z.string().trim().max(32).default(""),
  cover: optionalUrlSchema.default(""),
  status: bookStatusSchema.default("reading"),
  rating: z.coerce.number().int().min(0).max(5).default(0),
  progress: z.string().trim().max(80).default(""),
  category: z.string().trim().max(60).default(""),
  review: z.string().trim().max(2000).default(""),
  quote: z.string().trim().max(1000).default(""),
  noteSlug: z.string().trim().max(160).default(""),
  externalUrl: optionalUrlSchema.default(""),
  startedAt: z.string().trim().max(32).default(""),
  finishedAt: z.string().trim().max(32).default(""),
  isPinned: z.boolean().default(false),
  isVisible: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(-1000).max(10000).default(0),
});

export const updateBookInput = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    author: z.string().trim().max(120).optional(),
    isbn: z.string().trim().max(32).optional(),
    cover: optionalUrlSchema.optional(),
    status: bookStatusSchema.optional(),
    rating: z.coerce.number().int().min(0).max(5).optional(),
    progress: z.string().trim().max(80).optional(),
    category: z.string().trim().max(60).optional(),
    review: z.string().trim().max(2000).optional(),
    quote: z.string().trim().max(1000).optional(),
    noteSlug: z.string().trim().max(160).optional(),
    externalUrl: optionalUrlSchema.optional(),
    startedAt: z.string().trim().max(32).optional(),
    finishedAt: z.string().trim().max(32).optional(),
    isPinned: z.boolean().optional(),
    isVisible: z.boolean().optional(),
    sortOrder: z.coerce.number().int().min(-1000).max(10000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "至少提供一个修改字段",
  });

export type CreateBookInput = z.infer<typeof createBookInput>;
export type UpdateBookInput = z.infer<typeof updateBookInput>;

export interface BookDto {
  id: number;
  title: string;
  author: string;
  isbn: string;
  cover: string;
  status: BookStatusKey;
  rating: number;
  progress: string;
  category: string;
  review: string;
  quote: string;
  noteSlug: string;
  noteTitle: string | null;
  noteHref: string | null;
  externalUrl: string;
  startedAt: string;
  finishedAt: string;
  isPinned: boolean;
  isVisible: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface BooksPublicView {
  items: BookDto[];
  counts: Record<BookStatusKey, number>;
  total: number;
}

export interface BookIsbnLookupResult {
  isbn: string;
  title: string;
  author: string;
  cover: string;
  externalUrl: string;
  category: string;
}
