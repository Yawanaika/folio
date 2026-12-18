import { z } from "zod";

export const MIN_BOT_SECRET_LENGTH = 32;

const BLOCKED_WEBHOOK_HOSTS = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "instance-data",
]);

function isBlockedWebhookHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|]$/g, "").toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (BLOCKED_WEBHOOK_HOSTS.has(host)) return true;
  // Block IPv4 link-local / cloud metadata (169.254.0.0/16) and IPv6 link-local / EC2 metadata
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(host)) return true;
  if (host === "fd00:ec2::254") return true;
  if (/^::ffff:169\.254\./i.test(host)) return true;
  return false;
}

const optionalWebhookUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => {
    if (!v) return true;
    try {
      const parsed = new URL(v);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return false;
      }
      if (parsed.username || parsed.password) {
        return false;
      }
      return !isBlockedWebhookHost(parsed.hostname);
    } catch {
      return false;
    }
  }, "Webhook 地址必须是有效的 http:// 或 https:// 地址，且不能包含凭据或云元数据地址")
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
