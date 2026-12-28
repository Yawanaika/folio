import { z } from "zod";
import type { NewsletterSubscriberStatus } from "@/server/db/schema";

export const subscribeNewsletterInput = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("请输入有效的电子邮箱地址")
    .max(180),
  honeypot: z.string().max(100).optional().default(""),
});

export const broadcastNewsletterInput = z
  .object({
    mode: z.enum(["post", "custom"]).optional(),
    postId: z.coerce.number().int().positive().optional(),
    customSubject: z.string().trim().max(180).optional().default(""),
    introNote: z.string().trim().max(1000).optional().default(""),
    markdownBody: z.string().trim().max(50_000).optional().default(""),
  })
  .superRefine((v, ctx) => {
    const resolvedMode = v.mode ?? (v.postId ? "post" : "custom");
    if (resolvedMode === "post") {
      if (!v.postId) {
        ctx.addIssue({
          code: "custom",
          path: ["postId"],
          message: "请选择要推送的文章",
        });
      }
    } else {
      if (!v.customSubject.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["customSubject"],
          message: "自定义期刊必须填写邮件主题",
        });
      }
      if (!v.markdownBody.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["markdownBody"],
          message: "自定义期刊正文不能为空",
        });
      }
    }
  });

export const sendTestNewsletterInput = broadcastNewsletterInput.and(
  z.object({
    testEmail: z
      .string()
      .trim()
      .toLowerCase()
      .email("请输入有效的测试收件邮箱")
      .max(180),
  }),
);

export type SubscribeNewsletterInput = z.infer<typeof subscribeNewsletterInput>;
export type BroadcastNewsletterInput = z.input<typeof broadcastNewsletterInput>;
export type SendTestNewsletterInput = z.input<typeof sendTestNewsletterInput>;

export interface NewsletterPreviewResult {
  subject: string;
  html: string;
  text: string;
}

export interface NewsletterMonthlyDigest {
  subject: string;
  markdown: string;
  counts: {
    posts: number;
    memos: number;
    books: number;
    albums: number;
  };
}

export interface NewsletterSubscriberDto {
  id: number;
  email: string;
  status: NewsletterSubscriberStatus;
  confirmedAt: string | null;
  unsubscribedAt: string | null;
  createdAt: string;
}

export interface NewsletterBroadcastDto {
  id: number;
  postId: number | null;
  subject: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  createdAt: string;
}

export interface NewsletterAdminOverview {
  mailConfigured: boolean;
  stats: {
    active: number;
    pending: number;
    unsubscribed: number;
  };
  subscribers: NewsletterSubscriberDto[];
  broadcasts: NewsletterBroadcastDto[];
}
