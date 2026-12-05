import { z } from "zod";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const slugSchema = z
  .string()
  .trim()
  .min(1, "Slug 不能为空")
  .max(120, "Slug 过长")
  .regex(slugPattern, "Slug 仅支持小写字母、数字和连字符");

export const createCategoryInput = z.object({
  name: z.string().trim().min(1, "分类名不能为空").max(80),
  slug: slugSchema,
  description: z.string().trim().max(500).default(""),
  sortOrder: z.coerce.number().int().min(-1000).max(10000).default(0),
});

export const updateCategoryInput = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().max(500).optional(),
    sortOrder: z.coerce.number().int().min(-1000).max(10000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "至少提供一个修改字段" });

export const createTagInput = z.object({
  name: z.string().trim().min(1, "标签名不能为空").max(60),
  slug: slugSchema,
});

export const updateTagInput = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    slug: slugSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "至少提供一个修改字段" });

export type CreateCategoryInput = z.infer<typeof createCategoryInput>;
export type UpdateCategoryInput = z.infer<typeof updateCategoryInput>;
export type CreateTagInput = z.infer<typeof createTagInput>;
export type UpdateTagInput = z.infer<typeof updateTagInput>;

export interface CategoryDto {
  id: number;
  name: string;
  slug: string;
  description: string;
  sortOrder: number;
  postCount: number;
  createdAt: string;
}

export interface TagDto {
  id: number;
  name: string;
  slug: string;
  postCount: number;
  createdAt: string;
}
