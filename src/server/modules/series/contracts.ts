import { z } from "zod";
import type { PostKind, PostMaturity, PostStatus } from "@/server/db/schema";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const seriesSlugSchema = z
  .string()
  .trim()
  .min(1, "专栏 Slug 不能为空")
  .max(120, "专栏 Slug 过长")
  .regex(slugPattern, "Slug 仅支持小写字母、数字和连字符");

export const createSeriesInput = z.object({
  title: z.string().trim().min(1, "专栏名称不能为空").max(120),
  slug: z.union([z.literal(""), seriesSlugSchema]).optional().default(""),
  description: z.string().trim().max(1000).default(""),
  cover: z.string().trim().max(2048).default(""),
  sortOrder: z.coerce.number().int().min(-1000).max(10000).default(0),
  isVisible: z.boolean().default(true),
});

export const updateSeriesInput = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    slug: seriesSlugSchema.optional(),
    description: z.string().trim().max(1000).optional(),
    cover: z.string().trim().max(2048).optional(),
    sortOrder: z.coerce.number().int().min(-1000).max(10000).optional(),
    isVisible: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "至少提供一个修改字段",
  });

export const reorderSeriesPostsInput = z.object({
  orderedPostIds: z
    .array(z.coerce.number().int().positive())
    .max(500, "单次最多排序 500 个章节"),
});

export type CreateSeriesInput = z.infer<typeof createSeriesInput>;
export type UpdateSeriesInput = z.infer<typeof updateSeriesInput>;
export type ReorderSeriesPostsInput = z.infer<typeof reorderSeriesPostsInput>;

export interface SeriesAdminChapterDto {
  id: number;
  kind: PostKind;
  status: PostStatus;
  title: string;
  slug: string;
  seriesOrder: number;
  publishedAt: string | null;
}

export interface SeriesDto {
  id: number;
  slug: string;
  title: string;
  description: string;
  cover: string;
  sortOrder: number;
  isVisible: boolean;
  postCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SeriesChapterRef {
  id: number;
  kind: PostKind;
  maturity: PostMaturity | null;
  title: string;
  slug: string;
  summary: string;
  seriesOrder: number;
  readingTime: number;
  publishedAt: string | null;
  locked: boolean;
}

export interface SeriesDetailDto extends SeriesDto {
  posts: SeriesChapterRef[];
}

export interface PostSeriesContextDto {
  series: {
    id: number;
    slug: string;
    title: string;
    description: string;
  };
  index: number;
  total: number;
  items: SeriesChapterRef[];
  prev: SeriesChapterRef | null;
  next: SeriesChapterRef | null;
}
