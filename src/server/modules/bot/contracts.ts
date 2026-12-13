import { z } from "zod";

export const MIN_BOT_SECRET_LENGTH = 32;

const optionalWebhookUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => {
    if (!v) return true;
    try {
      const parsed = new URL(v);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "Webhook 地址必须是有效的 http:// 或 https:// 地址")
  .default("");

export const botSettingsInput = z.object({
  enabled: z.boolean().default(false),
  apiToken: z.string().trim().max(512).optional().default(""),
  clearApiToken: z.boolean().optional().default(false),
  notifyOnComment: z.boolean().default(false),
  webhookUrl: optionalWebhookUrlSchema,
  webhookSecret: z.string().trim().max(512).optional().default(""),
  clearWebhookSecret: z.boolean().optional().default(false),
});

export type BotSettingsInput = z.infer<typeof botSettingsInput>;

export interface BotSettingsView {
  enabled: boolean;
  apiTokenConfigured: boolean;
  notifyOnComment: boolean;
  webhookUrl: string;
  webhookSecretConfigured: boolean;
  webhookReady: boolean;
  source: "database" | "env" | "unconfigured";
}

export interface BotWebhookRuntimeConfig {
  url: string;
  secret: string;
}

export interface BotWebhookTestResult {
  ok: boolean;
  status: number;
  message: string;
}
