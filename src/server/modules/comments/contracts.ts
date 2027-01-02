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
  turnstileToken: z.string().trim().max(2048).optional(),
});

export const adminReplyCommentInput = z.object({
  parentId: z.coerce.number().int().min(1),
  content: z.string().trim().min(1, "回复内容不能为空").max(2000),
});

export const updateCommentStatusInput = z.object({
  status: commentStatusSchema,
});

export const batchCommentActionInput = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["approve", "pending", "spam", "delete"]),
    ids: z
      .array(z.coerce.number().int().positive())
      .min(1, "请至少选择一条评论")
      .max(200, "单次批量操作最多支持 200 条"),
  }),
  z.object({
    action: z.literal("purge_spam"),
  }),
]);

export const commentModerationSettingsSchema = z.object({
  requireApproval: z.boolean().default(false),
  allowGuestComments: z.boolean().default(true),
  blockedKeywords: z
    .array(z.string().trim().min(1).max(60))
    .max(200)
    .default([]),
  maxLinks: z.coerce.number().int().min(0).max(20).default(3),
  turnstileEnabled: z.boolean().default(false),
  turnstileSiteKey: z.string().trim().max(200).default(""),
});

export type EmailProvider = "resend" | "webhook" | "smtp";
export type SmtpSecurityMode = "starttls" | "tls" | "none";

export const updateCommentNotificationConfigInput = z.object({
  emailEnabled: z.boolean().default(false),
  emailProvider: z.enum(["resend", "webhook", "smtp"]).default("resend"),
  emailEndpoint: z.string().trim().max(400).default(""),
  emailApiKey: z.string().trim().max(256).optional(),
  emailFrom: z.string().trim().max(160).default(""),
  emailFromName: z.string().trim().max(80).default(""),
  emailReplyTo: z.string().trim().max(160).default(""),
  smtpHost: z.string().trim().max(253).optional(),
  smtpPort: z.coerce.number().int().min(1).max(65535).optional(),
  smtpSecurity: z.enum(["starttls", "tls", "none"]).optional(),
  smtpUser: z.string().trim().max(256).optional(),
  turnstileSecretKey: z.string().trim().max(256).optional(),
  clearTurnstileSecret: z.boolean().optional(),
});

export const testCommentNotificationEmailInput = z.object({
  to: z.email("请输入有效的测试收件邮箱").max(160),
});

export type BatchCommentActionInput = z.infer<typeof batchCommentActionInput>;
export type UpdateCommentNotificationConfigInput = z.infer<
  typeof updateCommentNotificationConfigInput
>;
export type TestCommentNotificationEmailInput = z.infer<
  typeof testCommentNotificationEmailInput
>;

export interface CommentNotificationConfigView {
  emailEnabled: boolean;
  emailProvider: EmailProvider;
  emailEndpoint: string;
  emailApiKeyConfigured: boolean;
  emailFrom: string;
  emailFromName: string;
  emailReplyTo: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: SmtpSecurityMode;
  smtpUser: string;
  turnstileSecretConfigured: boolean;
}

export interface BatchCommentResult {
  action: string;
  affected: number;
}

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
  rootTotal?: number;
  page?: number;
  size?: number;
  totalPages?: number;
  turnstileSiteKey?: string;
}

export interface AdminCommentListResult {
  items: AdminCommentDto[];
  total: number;
  pendingCount: number;
  settings: CommentModerationSettings;
}
