import { z } from "zod";
import type {
  CommentStatus,
  CommentTargetType,
  OAuthProviderKey,
  PostKind,
} from "@/server/db/schema";

export const commentTargetTypeSchema = z.enum([
  "guestbook",
  "post",
  "memo",
  "photo",
]);

export const commentStatusSchema = z.enum(["approved", "pending", "spam"]);

const optionalAuthorUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    if (!v) return true;
    try {
      const parsed = new URL(v);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "主页链接必须是有效的 http(s):// 地址")
  .default("");

const optionalEmailSchema = z
  .string()
  .trim()
  .max(160)
  .refine(
    (v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    "邮箱格式不正确",
  )
  .default("");

export const createCommentInput = z.object({
  targetType: commentTargetTypeSchema,
  targetId: z.coerce.number().int().min(0).default(0),
  parentId: z.coerce.number().int().min(1).nullable().optional(),
  authorName: z
    .string()
    .trim()
    .max(40, "昵称不能超过 40 字")
    .optional()
    .default(""),
  authorEmail: optionalEmailSchema,
  authorUrl: optionalAuthorUrlSchema,
  content: z
    .string()
    .trim()
    .min(1, "评论内容不能为空")
    .max(2000, "评论内容不能超过 2000 字"),
  honeypot: z.string().max(200).optional().default(""),
});

export const adminReplyCommentInput = z.object({
  parentId: z.coerce.number().int().min(1),
  content: z.string().trim().min(1, "回复内容不能为空").max(2000),
});

export const updateCommentStatusInput = z.object({
  status: commentStatusSchema,
});

export const commentModerationSettingsSchema = z.object({
  requireApproval: z.boolean().default(false),
  allowGuestComments: z.boolean().default(true),
});

export type CreateCommentInput = z.infer<typeof createCommentInput>;
export type CommentModerationSettings = z.infer<
  typeof commentModerationSettingsSchema
>;

export interface PublicCommentDto {
  id: number;
  targetType: CommentTargetType;
  targetId: number;
  parentId: number | null;
  authorName: string;
  authorUrl: string;
  authorAvatar: string;
  authorProvider: OAuthProviderKey | "";
  authorProfileUrl: string;
  avatarHash: string;
  content: string;
  isAdmin: boolean;
  createdAt: string;
  replies: PublicCommentDto[];
}

export interface CommentTargetDetail {
  type: CommentTargetType;
  id: number;
  label: string;
  title: string;
  excerpt: string;
  postKind: PostKind | "";
  albumTitle: string;
  albumSlug: string;
  href: string;
  thumbnailUrl: string;
}

export interface CommentParentSummary {
  id: number;
  authorName: string;
  excerpt: string;
}

export interface CommentWebhookPayload {
  event: "comment.created";
  deliveryId: string;
  occurredAt: string;
  comment: {
    id: number;
    status: CommentStatus;
    content: string;
    createdAt: string;
    author: {
      name: string;
      email: string;
      url: string;
      provider: OAuthProviderKey | "";
      profileUrl: string;
      isAdmin: boolean;
    };
    target: CommentTargetDetail & { url: string };
    parent: CommentParentSummary | null;
  };
}

export interface AdminCommentDto {
  id: number;
  targetType: CommentTargetType;
  targetId: number;
  targetLabel: string;
  targetHref: string;
  targetDetail?: CommentTargetDetail;
  parent?: CommentParentSummary | null;
  parentId: number | null;
  authorName: string;
  authorEmail: string;
  authorUrl: string;
  authorProvider: OAuthProviderKey | "";
  authorProfileUrl: string;
  content: string;
  status: CommentStatus;
  isAdmin: boolean;
  createdAt: string;
}

export interface CommentListResult {
  items: PublicCommentDto[];
  total: number;
}

export interface AdminCommentListResult {
  items: AdminCommentDto[];
  total: number;
  pendingCount: number;
  settings: CommentModerationSettings;
}
