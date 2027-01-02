import { z } from "zod";
import { isSafeInternalOrHttpUrl } from "@/lib/safe-url";
import type {
  ContentVisibility,
  PostKind,
  PostMaturity,
  PostStatus,
} from "@/server/db/schema";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const postKindSchema = z.enum(["post", "note", "page"]);
export const postMaturitySchema = z.enum(["seedling", "budding", "evergreen"]);
export const postStatusSchema = z.enum([
  "draft",
  "scheduled",
  "published",
  "archived",
]);
export const contentVisibilitySchema = z.enum(["public", "password", "auth"]);

export const postSlugSchema = z
  .string()
  .trim()
  .min(1, "Slug 不能为空")
  .max(160, "Slug 过长")
  .regex(slugPattern, "Slug 仅支持小写字母、数字和连字符");

const postTitleSchema = z.string().trim().min(1, "标题不能为空").max(200);
const postSummarySchema = z.string().trim().max(2000);
const postContentSchema = z.string().max(2_000_000);
const postCoverSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (v) => v === "" || isSafeInternalOrHttpUrl(v),
    "封面地址必须以 / 或 http(s):// 开头",
  );
const postCategoryIdSchema = z.coerce.number().int().min(1).nullable();
const postSeriesIdSchema = z.coerce.number().int().min(1).nullable();
const postSeriesOrderSchema = z.coerce.number().int().min(-1000).max(10000);
const postAccessHintSchema = z.string().trim().max(200);
const postAccessPasswordSchema = z.string().trim().max(128);
const postTagSlugsSchema = z
  .array(z.string().trim().min(1).max(80))
  .max(30);
const postSnapshotTagsSchema = z
  .array(z.string().trim().min(1).max(120))
  .max(30);
const isoDateNullable = z.iso.datetime().nullable();

export const publicPostListQuery = z.object({
  kind: z.enum(["post", "note"]).optional(),
  maturity: postMaturitySchema.optional(),
  category: z.string().trim().min(1).max(120).optional(),
  tag: z.string().trim().min(1).max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(12),
});

export const adminPostListQuery = z.object({
  kind: postKindSchema.optional(),
  status: postStatusSchema.optional(),
  category: z.string().trim().min(1).max(120).optional(),
  tag: z.string().trim().min(1).max(120).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
});

export const createPostInput = z
  .object({
    kind: postKindSchema.default("post"),
    maturity: postMaturitySchema.nullable().optional(),
    title: postTitleSchema,
    slug: z.union([z.literal(""), postSlugSchema]).optional().default(""),
    summary: postSummarySchema.default(""),
    content: postContentSchema.default(""),
    cover: postCoverSchema.default(""),
    categoryId: postCategoryIdSchema.optional(),
    seriesId: postSeriesIdSchema.optional(),
    seriesOrder: postSeriesOrderSchema.optional(),
    tags: postTagSlugsSchema.default([]),
    status: postStatusSchema.default("draft"),
    visibility: contentVisibilitySchema.optional(),
    accessPassword: postAccessPasswordSchema.optional(),
    accessHint: postAccessHintSchema.optional(),
    isPinned: z.boolean().default(false),
    publishedAt: isoDateNullable.optional(),
    scheduledAt: isoDateNullable.optional(),
  })
  .refine(
    (v) => v.status !== "scheduled" || Boolean(v.scheduledAt),
    { message: "定时发布状态必须设置 scheduledAt", path: ["scheduledAt"] },
  );

export const updatePostInput = z
  .object({
    kind: postKindSchema.optional(),
    maturity: postMaturitySchema.nullable().optional(),
    title: postTitleSchema.optional(),
    slug: postSlugSchema.optional(),
    summary: postSummarySchema.optional(),
    content: postContentSchema.optional(),
    cover: postCoverSchema.optional(),
    categoryId: postCategoryIdSchema.optional(),
    seriesId: postSeriesIdSchema.optional(),
    seriesOrder: postSeriesOrderSchema.optional(),
    tags: postTagSlugsSchema.optional(),
    status: postStatusSchema.optional(),
    visibility: contentVisibilitySchema.optional(),
    accessPassword: postAccessPasswordSchema.optional(),
    clearAccessPassword: z.boolean().optional(),
    accessHint: postAccessHintSchema.optional(),
    isPinned: z.boolean().optional(),
    publishedAt: isoDateNullable.optional(),
    scheduledAt: isoDateNullable.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "至少提供一个修改字段" })
  .refine(
    (v) => v.status !== "scheduled" || Boolean(v.scheduledAt),
    { message: "定时发布状态必须设置 scheduledAt", path: ["scheduledAt"] },
  );

export const postSnapshotSchema = z.object({
  kind: postKindSchema,
  maturity: postMaturitySchema.nullable(),
  title: postTitleSchema,
  slug: postSlugSchema,
  summary: postSummarySchema,
  content: postContentSchema,
  cover: postCoverSchema,
  categoryId: postCategoryIdSchema,
  seriesId: postSeriesIdSchema.optional(),
  seriesOrder: postSeriesOrderSchema.optional(),
  tags: postSnapshotTagsSchema,
  status: postStatusSchema,
  visibility: contentVisibilitySchema.optional(),
  accessHint: postAccessHintSchema.optional(),
  isPinned: z.boolean(),
  publishedAt: isoDateNullable,
  scheduledAt: isoDateNullable,
});

export const batchPostsInput = z.object({
  ids: z
    .array(z.coerce.number().int().positive())
    .min(1, "请至少选择一篇文章")
    .max(200, "单次批量操作最多支持 200 篇"),
  action: z.enum([
    "publish",
    "draft",
    "archive",
    "setCategory",
    "setSeries",
    "delete",
  ]),
  categoryId: postCategoryIdSchema.optional(),
  seriesId: postSeriesIdSchema.optional(),
});

export type PublicPostListQuery = z.infer<typeof publicPostListQuery>;
export type AdminPostListQuery = z.infer<typeof adminPostListQuery>;
export type CreatePostInput = z.infer<typeof createPostInput>;
export type UpdatePostInput = z.infer<typeof updatePostInput>;
export type BatchPostsInput = z.infer<typeof batchPostsInput>;
export type PostSnapshot = z.infer<typeof postSnapshotSchema>;

export interface BatchPostsResult {
  action: BatchPostsInput["action"];
  affected: number;
}

export interface PostCategoryRef {
  id: number;
  name: string;
  slug: string;
}

export interface PostSeriesRef {
  id: number;
  title: string;
  slug: string;
}

export interface PostTagRef {
  id: number;
  name: string;
  slug: string;
}

export interface PostLinkRef {
  id: number;
  kind: PostKind;
  title: string;
  slug: string;
  summary: string;
}

export interface PostSummaryDto {
  id: number;
  kind: PostKind;
  maturity: PostMaturity | null;
  title: string;
  slug: string;
  summary: string;
  cover: string;
  category: PostCategoryRef | null;
  series?: PostSeriesRef | null;
  seriesOrder?: number;
  tags: PostTagRef[];
  status: PostStatus;
  visibility?: ContentVisibility;
  accessHint?: string;
  hasPassword?: boolean;
  isPinned: boolean;
  views: number;
  likes: number;
  wordCount: number;
  readingTime: number;
  publishedAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PostDetailDto extends PostSummaryDto {
  content: string;
  outboundLinks: PostLinkRef[];
  backlinks: PostLinkRef[];
  related?: PostLinkRef[];
  prev: PostLinkRef | null;
  next: PostLinkRef | null;
}

export interface PaginatedPostsDto {
  items: PostSummaryDto[];
  total: number;
  page: number;
  size: number;
  totalPages: number;
}

export interface PostRevisionDto {
  id: number;
  postId: number;
  snapshot: PostSnapshot;
  createdAt: string;
}

export interface PostDraftDto {
  postId: number;
  snapshot: PostSnapshot;
  updatedAt: string;
}
