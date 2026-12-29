import { z } from "zod";
import { isSafeInternalOrHttpUrl } from "@/lib/safe-url";
import type { ContentVisibility } from "@/server/db/schema";

const memoVisibilitySchema = z.enum(["public", "password", "auth"]);

const imageUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (v) => isSafeInternalOrHttpUrl(v),
    "图片地址必须以 / 或 http(s):// 开头",
  );

export const createMemoInput = z.object({
  content: z.string().trim().min(1, "内容不能为空").max(5000, "内容过长"),
  images: z.array(imageUrlSchema).max(9).default([]),
  tags: z.string().trim().max(200).default(""),
  mood: z.string().trim().max(40).default(""),
  isPinned: z.boolean().default(false),
  isPublic: z.boolean().default(true),
  visibility: memoVisibilitySchema.optional(),
  accessPassword: z.string().trim().max(128).optional(),
  accessHint: z.string().trim().max(200).optional(),
});

export const updateMemoInput = z
  .object({
    content: z.string().trim().min(1).max(5000).optional(),
    images: z.array(imageUrlSchema).max(9).optional(),
    tags: z.string().trim().max(200).optional(),
    mood: z.string().trim().max(40).optional(),
    isPinned: z.boolean().optional(),
    isPublic: z.boolean().optional(),
    visibility: memoVisibilitySchema.optional(),
    accessPassword: z.string().trim().max(128).optional(),
    clearAccessPassword: z.boolean().optional(),
    accessHint: z.string().trim().max(200).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "至少提供一个修改字段",
  });

export type CreateMemoInput = z.infer<typeof createMemoInput>;
export type UpdateMemoInput = z.infer<typeof updateMemoInput>;

export interface MemoDto {
  id: number;
  content: string;
  images: string[];
  tags: string;
  tagList: string[];
  mood: string;
  isPinned: boolean;
  isPublic: boolean;
  visibility?: ContentVisibility;
  accessHint?: string;
  hasPassword?: boolean;
  locked?: boolean;
  likes: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MemoListResult {
  items: MemoDto[];
  total: number;
  page: number;
  size: number;
  totalPages: number;
  tags: Array<{ name: string; count: number }>;
}
