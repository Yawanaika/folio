import { z } from "zod";

export const mediaListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(24),
  type: z.enum(["all", "image", "video"]).optional().default("all"),
});

export type MediaListQuery = z.infer<typeof mediaListQuery>;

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
  createdAt: string;
}

export interface PaginatedMediaDto {
  items: MediaDto[];
  total: number;
  page: number;
  size: number;
  totalPages: number;
}
