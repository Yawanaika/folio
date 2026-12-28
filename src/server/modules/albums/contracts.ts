import { z } from "zod";
import type { ContentVisibility } from "@/server/db/schema";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const albumVisibilitySchema = z.enum(["public", "password", "auth"]);

const safeUrl = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (v) =>
      v === "" ||
      v.startsWith("/") ||
      v.startsWith("https://") ||
      v.startsWith("http://"),
    "图片地址必须以 / 或 http(s):// 开头",
  );

export const createAlbumInput = z.object({
  title: z.string().trim().min(1, "相册标题不能为空").max(100),
  slug: z
    .string()
    .trim()
    .min(1, "Slug 不能为空")
    .max(120)
    .regex(slugPattern, "Slug 仅支持小写字母、数字和连字符"),
  description: z.string().trim().max(500).default(""),
  cover: safeUrl.default(""),
  sortOrder: z.coerce.number().int().min(-1000).max(10000).default(0),
  isPublic: z.boolean().default(true),
  visibility: albumVisibilitySchema.optional(),
  accessPassword: z.string().trim().max(128).optional(),
  accessHint: z.string().trim().max(200).optional(),
});

export const updateAlbumInput = z
  .object({
    title: z.string().trim().min(1).max(100).optional(),
    slug: z.string().trim().min(1).max(120).regex(slugPattern).optional(),
    description: z.string().trim().max(500).optional(),
    cover: safeUrl.optional(),
    sortOrder: z.coerce.number().int().min(-1000).max(10000).optional(),
    isPublic: z.boolean().optional(),
    visibility: albumVisibilitySchema.optional(),
    accessPassword: z.string().trim().max(128).optional(),
    clearAccessPassword: z.boolean().optional(),
    accessHint: z.string().trim().max(200).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "至少提供一个修改字段" });

export const createPhotoInput = z.object({
  albumId: z.coerce.number().int().min(1),
  title: z.string().trim().max(120).default(""),
  caption: z.string().trim().max(1000).default(""),
  url: z
    .string()
    .trim()
    .min(1, "照片地址不能为空")
    .max(2048)
    .refine(
      (v) =>
        v.startsWith("/") || v.startsWith("https://") || v.startsWith("http://"),
      "照片地址必须以 / 或 http(s):// 开头",
    ),
  remotePath: z.string().trim().max(2048).default(""),
  width: z.coerce.number().int().min(0).default(0),
  height: z.coerce.number().int().min(0).default(0),
  sizeBytes: z.coerce.number().int().min(0).default(0),
  mime: z.string().trim().max(64).default(""),
  location: z.string().trim().max(120).default(""),
  camera: z.string().trim().max(120).default(""),
  takenAt: z.string().trim().max(40).default(""),
  sortOrder: z.coerce.number().int().min(-1000).max(10000).default(0),
});

export const updatePhotoInput = z
  .object({
    title: z.string().trim().max(120).optional(),
    caption: z.string().trim().max(1000).optional(),
    location: z.string().trim().max(120).optional(),
    camera: z.string().trim().max(120).optional(),
    takenAt: z.string().trim().max(40).optional(),
    sortOrder: z.coerce.number().int().min(-1000).max(10000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "至少提供一个修改字段" });

export type CreateAlbumInput = z.infer<typeof createAlbumInput>;
export type UpdateAlbumInput = z.infer<typeof updateAlbumInput>;
export type CreatePhotoInput = z.infer<typeof createPhotoInput>;
export type UpdatePhotoInput = z.infer<typeof updatePhotoInput>;

export interface AlbumDto {
  id: number;
  title: string;
  slug: string;
  description: string;
  cover: string;
  photoCount: number;
  sortOrder: number;
  isPublic: boolean;
  visibility?: ContentVisibility;
  accessHint?: string;
  hasPassword?: boolean;
  locked?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PhotoDto {
  id: number;
  albumId: number;
  albumTitle?: string;
  albumSlug?: string;
  title: string;
  caption: string;
  url: string;
  remotePath: string;
  width: number;
  height: number;
  sizeBytes: number;
  mime: string;
  location: string;
  camera: string;
  takenAt: string;
  sortOrder: number;
  createdAt: string;
}
