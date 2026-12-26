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

export const broadcastNewsletterInput = z.object({
  postId: z.coerce.number().int().positive(),
  customSubject: z.string().trim().max(180).optional().default(""),
  introNote: z.string().trim().max(1000).optional().default(""),
});

export type SubscribeNewsletterInput = z.infer<typeof subscribeNewsletterInput>;
export type BroadcastNewsletterInput = z.infer<typeof broadcastNewsletterInput>;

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
