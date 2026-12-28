import { z } from "zod";

const httpUrlSchema = z
  .string()
  .trim()
  .min(1, "书签链接不能为空")
  .max(2048)
  .refine((v) => {
    try {
      const parsed = new URL(v);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "书签链接必须是有效的 http(s):// 地址");

const optionalIconSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (v) =>
      v === "" ||
      v.startsWith("/") ||
      v.startsWith("https://") ||
      v.startsWith("http://"),
    "图标地址必须以 / 或 http(s):// 开头",
  );

export const createBookmarkInput = z.object({
  title: z.string().trim().max(120).default(""),
  url: httpUrlSchema,
  description: z.string().trim().max(400).default(""),
  category: z.string().trim().min(1).max(40).default("常用"),
  icon: optionalIconSchema.default(""),
  tags: z.string().trim().max(200).default(""),
  isFeatured: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(-1000).max(10000).default(0),
  isVisible: z.boolean().default(true),
});

export const bookmarkMetadataInput = z.object({
  url: httpUrlSchema,
});

export type BookmarkMetadataInput = z.infer<typeof bookmarkMetadataInput>;

export interface BookmarkMetadataDto {
  url: string;
  finalUrl: string;
  title: string;
  fallbackTitle: string;
  icon: string;
  fetched: boolean;
}

export const updateBookmarkInput = z
  .object({
    title: z.string().trim().max(120).optional(),
    url: httpUrlSchema.optional(),
    description: z.string().trim().max(400).optional(),
    category: z.string().trim().min(1).max(40).optional(),
    icon: optionalIconSchema.optional(),
    tags: z.string().trim().max(200).optional(),
    isFeatured: z.boolean().optional(),
    sortOrder: z.coerce.number().int().min(-1000).max(10000).optional(),
    isVisible: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "至少提供一个修改字段",
  });

export const batchBookmarksInput = z.object({
  ids: z
    .array(z.coerce.number().int().positive())
    .min(1, "请至少选择一条书签")
    .max(200, "单次批量操作最多支持 200 条"),
  action: z.enum([
    "setCategory",
    "show",
    "hide",
    "feature",
    "unfeature",
    "delete",
  ]),
  category: z.string().trim().min(1).max(40).optional(),
});

export type CreateBookmarkInput = z.infer<typeof createBookmarkInput>;
export type UpdateBookmarkInput = z.infer<typeof updateBookmarkInput>;
export type BatchBookmarksInput = z.infer<typeof batchBookmarksInput>;

export interface BatchBookmarksResult {
  action: BatchBookmarksInput["action"];
  affected: number;
}

export interface BookmarkDto {
  id: number;
  title: string;
  url: string;
  description: string;
  category: string;
  icon: string;
  tags: string;
  tagList: string[];
  isFeatured: boolean;
  sortOrder: number;
  isVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BookmarkCategorySummary {
  name: string;
  count: number;
}
