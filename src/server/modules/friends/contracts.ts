import { z } from "zod";

const httpUrl = z
  .string()
  .trim()
  .min(1, "网址不能为空")
  .max(2048)
  .refine(
    (v) => v.startsWith("https://") || v.startsWith("http://"),
    "友链地址必须以 http:// 或 https:// 开头",
  );

const optionalImageUrl = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (v) =>
      v === "" ||
      v.startsWith("/") ||
      v.startsWith("https://") ||
      v.startsWith("http://"),
    "头像地址必须以 / 或 http(s):// 开头",
  );

const optionalHttpUrl = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (v) => v === "" || v.startsWith("https://") || v.startsWith("http://"),
    "RSS 地址必须以 http:// 或 https:// 开头",
  );

export const createFriendInput = z.object({
  name: z.string().trim().min(1, "站点名称不能为空").max(80),
  url: httpUrl,
  avatar: optionalImageUrl.default(""),
  description: z.string().trim().max(400).default(""),
  category: z.string().trim().min(1).max(40).default("友邻"),
  rssUrl: optionalHttpUrl.optional(),
  sortOrder: z.coerce.number().int().min(-1000).max(10000).default(0),
  isVisible: z.boolean().default(true),
});

export const updateFriendInput = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    url: httpUrl.optional(),
    avatar: optionalImageUrl.optional(),
    description: z.string().trim().max(400).optional(),
    category: z.string().trim().min(1).max(40).optional(),
    rssUrl: optionalHttpUrl.optional(),
    sortOrder: z.coerce.number().int().min(-1000).max(10000).optional(),
    isVisible: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "至少提供一个修改字段" });

export type CreateFriendInput = z.infer<typeof createFriendInput>;
export type UpdateFriendInput = z.infer<typeof updateFriendInput>;

export interface FriendLinkDto {
  id: number;
  name: string;
  url: string;
  avatar: string;
  description: string;
  category: string;
  rssUrl: string;
  rssLastSyncedAt: string | null;
  rssLastError: string;
  sortOrder: number;
  isVisible: boolean;
  lastCheckedAt: string | null;
  lastStatusCode: number | null;
  lastCheckOk: boolean | null;
  lastCheckError: string;
  createdAt: string;
  updatedAt: string;
}

export interface FriendHealthCheckSummary {
  total: number;
  healthy: number;
  unhealthy: number;
  items: FriendLinkDto[];
}

export interface FriendFeedItemDto {
  id: number;
  friendId: number;
  friendName: string;
  friendUrl: string;
  friendAvatar: string;
  title: string;
  url: string;
  summary: string;
  publishedAt: string;
}

export interface FriendFeedSyncSummary {
  totalFeeds: number;
  succeeded: number;
  failed: number;
  itemsUpserted: number;
}
