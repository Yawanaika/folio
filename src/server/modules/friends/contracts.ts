import { z } from "zod";
import { isSafeHttpUrl, isSafeInternalOrHttpUrl } from "@/lib/safe-url";
import type { FriendLinkStatus } from "@/server/db/schema";

const httpUrl = z
  .string()
  .trim()
  .min(1, "网址不能为空")
  .max(2048)
  .refine(
    (v) => isSafeHttpUrl(v),
    "友链地址必须以 http:// 或 https:// 开头",
  );

const optionalImageUrl = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (v) => v === "" || isSafeInternalOrHttpUrl(v),
    "头像地址必须以 / 或 http(s):// 开头",
  );

const optionalHttpUrl = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (v) => v === "" || isSafeHttpUrl(v),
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
    status: z.enum(["approved", "pending", "rejected"]).optional(),
    reviewNote: z.string().trim().max(300).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "至少提供一个修改字段" });

export const applyFriendInput = z.object({
  name: z.string().trim().min(1, "站点名称不能为空").max(80),
  url: httpUrl,
  avatar: optionalHttpUrl.optional().default(""),
  description: z.string().trim().min(1, "请填写一句话站点简介").max(300),
  rssUrl: optionalHttpUrl.optional().default(""),
  applicantEmail: z
    .string()
    .trim()
    .max(180)
    .refine(
      (v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
      "联系邮箱格式不正确",
    )
    .optional()
    .default(""),
  honeypot: z.string().max(100).optional().default(""),
  turnstileToken: z.string().trim().max(4096).optional().default(""),
});

export const importOpmlInput = z.object({
  xml: z
    .string()
    .trim()
    .min(10, "OPML 内容不能为空")
    .max(1_000_000, "OPML 文件过大（上限 1MB）"),
  category: z.string().trim().min(1).max(40).optional().default("友邻"),
});

export type CreateFriendInput = z.infer<typeof createFriendInput>;
export type UpdateFriendInput = z.infer<typeof updateFriendInput>;
export type ApplyFriendInput = z.input<typeof applyFriendInput>;
export type ImportOpmlInput = z.input<typeof importOpmlInput>;

export interface FriendOpmlImportSummary {
  imported: number;
  skipped: number;
  failed: number;
}

export interface PublicFriendLinkDto {
  id: number;
  name: string;
  url: string;
  avatar: string;
  description: string;
  category: string;
  rssUrl: string;
  rssLastSyncedAt: string | null;
  sortOrder: number;
  isVisible: boolean;
  status: FriendLinkStatus;
  createdAt: string;
  updatedAt: string;
}

export interface FriendLinkDto extends PublicFriendLinkDto {
  rssLastError: string;
  applicantEmail: string;
  reviewNote: string;
  lastCheckedAt: string | null;
  lastStatusCode: number | null;
  lastCheckOk: boolean | null;
  lastCheckError: string;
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
