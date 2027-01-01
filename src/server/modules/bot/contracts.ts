import { z } from "zod";

export const MIN_BOT_SECRET_LENGTH = 32;

const BLOCKED_WEBHOOK_HOSTS = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "instance-data",
]);

function parseIpv6Hextets(raw: string): number[] | null {
  if (!raw.includes(":") || raw.includes(".")) return null;
  const halves = raw.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;
  const parts = [
    ...left,
    ...Array.from({ length: missing }, () => "0"),
    ...right,
  ];
  if (parts.length !== 8) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^[0-9a-f]{1,4}$/i.test(p)) return null;
    out.push(Number.parseInt(p, 16));
  }
  return out;
}

export function isBlockedWebhookHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|]$/g, "").toLowerCase().replace(/\.+$/, "");
  if (!host) return true;
  if (BLOCKED_WEBHOOK_HOSTS.has(host)) return true;
  // Block IPv4 link-local / cloud metadata (169.254.0.0/16)
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  // Block IPv4-mapped IPv6 dotted form (e.g. ::ffff:169.254.169.254)
  if (/^(?:(?:0{1,4}:){5}|::)ffff:169\.254\.\d{1,3}\.\d{1,3}$/i.test(host)) {
    return true;
  }
  // Parse IPv6 (handles Node URL's hex normalization e.g. ::ffff:a9fe:a9fe,
  // link-local fe80::/10, and AWS EC2 metadata fd00:ec2::254 in any form)
  const hextets = parseIpv6Hextets(host);
  if (hextets) {
    // fe80::/10 link-local
    if ((hextets[0]! & 0xffc0) === 0xfe80) return true;
    // fd00:ec2::254 AWS IMDS IPv6
    if (
      hextets[0] === 0xfd00 &&
      hextets[1] === 0x0ec2 &&
      hextets[2] === 0 &&
      hextets[3] === 0 &&
      hextets[4] === 0 &&
      hextets[5] === 0 &&
      hextets[6] === 0 &&
      hextets[7] === 0x0254
    ) {
      return true;
    }
    // ::ffff:169.254.0.0/112 (hex 0xa9fe)
    if (
      hextets[0] === 0 &&
      hextets[1] === 0 &&
      hextets[2] === 0 &&
      hextets[3] === 0 &&
      hextets[4] === 0 &&
      hextets[5] === 0xffff &&
      hextets[6] === 0xa9fe
    ) {
      return true;
    }
  }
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
