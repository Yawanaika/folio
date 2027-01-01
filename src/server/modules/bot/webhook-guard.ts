import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isBlockedWebhookHost } from "./contracts";

/**
 * Validates a Bot Webhook URL against cloud metadata / link-local SSRF while
 * still allowing trusted Docker service hostnames (e.g. `http://doro-bot:8090`).
 * Performs DNS resolution check on real outbound calls so DNS records pointing
 * to 169.254.0.0/16, fe80::/10, fd00:ec2::254, or ::ffff:169.254.* are blocked.
 */
export async function assertSafeBotWebhookTarget(
  rawUrl: string,
  options?: {
    lookupFn?: typeof lookup;
    skipDns?: boolean;
  },
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Bot Webhook URL 格式无效");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Bot Webhook 仅支持 http:// 或 https:// 协议");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Bot Webhook URL 不能包含凭据");
  }
  if (isBlockedWebhookHost(parsed.hostname)) {
    throw new Error("拒绝向云元数据或链路本地地址发送 Bot Webhook");
  }

  const bareHost = parsed.hostname.replace(/^\[|]$/g, "");
  if (options?.skipDns || isIP(bareHost)) {
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    const fn = options?.lookupFn ?? lookup;
    resolved = await fn(bareHost, { all: true, order: "verbatim" });
  } catch {
    throw new Error("无法解析 Bot Webhook 域名");
  }

  if (resolved.some((entry) => isBlockedWebhookHost(entry.address))) {
    throw new Error("Bot Webhook 域名解析到云元数据或链路本地地址，已拦截");
  }

  return parsed;
}
