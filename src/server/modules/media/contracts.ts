import { z } from "zod";

export const mediaListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(24),
  type: z.enum(["all", "image", "video"]).optional().default("all"),
  blurred: z.enum(["all", "blurred", "normal"]).optional().default("all"),
  q: z.string().trim().max(120).optional().default(""),
});

export const updateMediaInput = z.object({
  isBlurred: z.boolean(),
});

export const syncMediaInput = z.object({
  folder: z
    .string()
    .trim()
    .max(120, "目录前缀最多 120 个字符")
    .refine((v) => !v.includes("..") && !v.includes("\\"), "目录前缀不合法")
    .default(""),
  pruneMissing: z.boolean().default(false),
  defaultBlur: z.boolean().optional(),
});

export const batchMediaInput = z.object({
  ids: z
    .array(z.coerce.number().int().positive())
    .min(1, "请至少选择一项媒体资源")
    .max(200, "单次批量操作最多支持 200 项"),
  action: z.enum(["blur", "unblur", "delete"]),
  deleteRemote: z.boolean().default(false),
  force: z.boolean().default(false),
});

export type UpdateMediaInput = z.infer<typeof updateMediaInput>;
export type SyncMediaInput = z.input<typeof syncMediaInput>;
export type BatchMediaInput = z.input<typeof batchMediaInput>;

export interface SafeExifDto {
  camera: string;
  lens: string;
  params: string;
  takenAt: string;
  cameraSummary: string;
}

export interface MediaDto {
  id: number;
  storage: string;
  remotePath: string;
  url: string;
  uploadChannel: string;
  uploadFolder: string;
  mime: string;
  width: number;
  height: number;
  sizeBytes: number;
  isBlurred: boolean;
  exif?: SafeExifDto | null;
  createdAt: string;
}

export interface PaginatedMediaDto {
  items: MediaDto[];
  total: number;
  page: number;
  size: number;
  totalPages: number;
}

export interface MediaSyncResult {
  scanned: number;
  inserted: number;
  updated: number;
  pruned: number;
  skipped: number;
}

export interface MediaBatchResult {
  action: "blur" | "unblur" | "delete";
  affected: number;
  skipped: number;
  remoteDeleted: number;
}

export type MediaReferenceSource =
  | "post"
  | "draft"
  | "series"
  | "book"
  | "memo"
  | "album"
  | "photo"
  | "project"
  | "friend"
  | "anime"
  | "bookmark"
  | "music"
  | "user"
  | "setting";

export interface MediaReferenceDto {
  source: MediaReferenceSource;
  id: string | number;
  label: string;
}
