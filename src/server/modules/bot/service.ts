import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/server/db/client";
import { siteSetting } from "@/server/db/schema";
import { env } from "@/server/env";
import { errors } from "@/server/http/errors";
import { signCommentWebhook } from "@/server/modules/comments/notify";
import {
  botSettingsInput,
  MIN_BOT_SECRET_LENGTH,
  type BotSettingsInput,
  type BotSettingsView,
  type BotWebhookRuntimeConfig,
  type BotWebhookTestResult,
} from "./contracts";
import { decryptBotSecret, encryptBotSecret } from "./secrets";
import { assertSafeBotWebhookTarget } from "./webhook-guard";

export const BOT_SETTINGS_KEY = "private.bot.integration";

const storedBotSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  apiTokenEnc: z.string().default(""),
  notifyOnComment: z.boolean().default(false),
  webhookUrl: z.string().default(""),
  webhookSecretEnc: z.string().default(""),
});

type StoredBotSettings = z.infer<typeof storedBotSettingsSchema>;

interface EnvBotFallback {
  apiToken: string;
  webhookUrl: string;
  webhookSecret: string;
}

function loadEnvFallback(): EnvBotFallback | null {
  const apiToken = env.BOT_API_TOKEN?.trim() ?? "";
  const webhookUrl = env.BOT_WEBHOOK_URL?.trim() ?? "";
  const webhookSecret = env.BOT_WEBHOOK_SECRET?.trim() ?? "";
  if (!apiToken && !(webhookUrl && webhookSecret)) {
    return null;
  }
  return { apiToken, webhookUrl, webhookSecret };
}

function normalizeWebhookUrl(raw: string): string {
  return raw.trim();
}

export function createBotService(db: AppDatabase) {
  function readStoredRow(): StoredBotSettings | null {
    const row = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, BOT_SETTINGS_KEY))
      .get();
    if (!row) return null;
    const parsed = storedBotSettingsSchema.safeParse(row.valueJson);
    return parsed.success ? parsed.data : null;
  }

  function toView(stored: StoredBotSettings | null): BotSettingsView {
    if (stored) {
      const apiTokenConfigured = stored.apiTokenEnc.length > 0;
      const webhookSecretConfigured = stored.webhookSecretEnc.length > 0;
      const webhookReady =
        stored.enabled &&
        stored.notifyOnComment &&
        Boolean(stored.webhookUrl.trim()) &&
        webhookSecretConfigured;
      return {
        enabled: stored.enabled,
        apiTokenConfigured,
        notifyOnComment: stored.notifyOnComment,
        webhookUrl: stored.webhookUrl,
        webhookSecretConfigured,
        webhookReady,
        source: "database",
      };
    }

    const fallback = loadEnvFallback();
    if (fallback) {
      const apiTokenConfigured = fallback.apiToken.length >= MIN_BOT_SECRET_LENGTH;
      const webhookSecretConfigured =
        fallback.webhookSecret.length >= MIN_BOT_SECRET_LENGTH;
      const webhookReady = Boolean(fallback.webhookUrl && webhookSecretConfigured);
      return {
        enabled: apiTokenConfigured || webhookReady,
        apiTokenConfigured,
        notifyOnComment: webhookReady,
        webhookUrl: fallback.webhookUrl,
        webhookSecretConfigured,
        webhookReady,
        source: "env",
      };
    }

    return {
      enabled: false,
      apiTokenConfigured: false,
      notifyOnComment: false,
      webhookUrl: "",
      webhookSecretConfigured: false,
      webhookReady: false,
      source: "unconfigured",
    };
  }

  return {
    getSettings(): BotSettingsView {
      return toView(readStoredRow());
    },

    saveSettings(rawInput: BotSettingsInput): BotSettingsView {
      const input = botSettingsInput.parse(rawInput);
      const current = readStoredRow();

      if (input.clearApiToken && input.apiToken) {
        throw errors.validation("清除 API Token 时不能同时提交新 Token");
      }
      if (input.clearWebhookSecret && input.webhookSecret) {
        throw errors.validation("清除签名密钥时不能同时提交新密钥");
      }

      if (input.apiToken && input.apiToken.length < MIN_BOT_SECRET_LENGTH) {
        throw errors.validation(
          `Bot API Token 长度至少需要 ${MIN_BOT_SECRET_LENGTH} 个字符`,
        );
      }
      if (
        input.webhookSecret &&
        input.webhookSecret.length < MIN_BOT_SECRET_LENGTH
      ) {
        throw errors.validation(
          `Webhook 签名密钥长度至少需要 ${MIN_BOT_SECRET_LENGTH} 个字符`,
        );
      }

      if (
        (input.apiToken || input.webhookSecret) &&
        (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32)
      ) {
        throw errors.validation(
          "请先配置至少 32 个字符的 AUTH_SECRET，再保存加密密钥",
        );
      }

      const apiTokenEnc = input.clearApiToken
        ? ""
        : input.apiToken
          ? encryptBotSecret(input.apiToken)
          : (current?.apiTokenEnc ?? "");

      const webhookSecretEnc = input.clearWebhookSecret
        ? ""
        : input.webhookSecret
          ? encryptBotSecret(input.webhookSecret)
          : (current?.webhookSecretEnc ?? "");

      const webhookUrl = normalizeWebhookUrl(input.webhookUrl);
      const notifyOnComment = input.enabled ? input.notifyOnComment : false;

      if (notifyOnComment && (!webhookUrl || !webhookSecretEnc)) {
        throw errors.validation(
          "开启评论自动推送前，必须填写 Webhook 地址和签名密钥",
        );
      }

      const nextValue: StoredBotSettings = {
        enabled: input.enabled,
        apiTokenEnc,
        notifyOnComment,
        webhookUrl,
        webhookSecretEnc,
      };

      const now = new Date();
      db.insert(siteSetting)
        .values({
          key: BOT_SETTINGS_KEY,
          valueJson: nextValue,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: siteSetting.key,
          set: { valueJson: nextValue, updatedAt: now },
        })
        .run();

      return toView(nextValue);
    },

    /**
     * Returns the decrypted API Bearer token when Bot integration is enabled,
     * or null when disabled/unconfigured.
     */
    getRuntimeApiToken(): string | null {
      const stored = readStoredRow();
      if (stored) {
        if (!stored.enabled || !stored.apiTokenEnc) return null;
        try {
          const decrypted = decryptBotSecret(stored.apiTokenEnc).trim();
          return decrypted.length >= MIN_BOT_SECRET_LENGTH ? decrypted : null;
        } catch {
          return null;
        }
      }

      const fallback = loadEnvFallback();
      if (fallback && fallback.apiToken.length >= MIN_BOT_SECRET_LENGTH) {
        return fallback.apiToken;
      }
      return null;
    },

    /**
     * Returns the active webhook URL + decrypted HMAC secret when comment push
     * is enabled and completely configured; otherwise null (default: do not push).
     */
    getRuntimeWebhookConfig(): BotWebhookRuntimeConfig | null {
      const stored = readStoredRow();
      if (stored) {
        if (
          !stored.enabled ||
          !stored.notifyOnComment ||
          !stored.webhookUrl.trim() ||
          !stored.webhookSecretEnc
        ) {
          return null;
        }
        try {
          const secret = decryptBotSecret(stored.webhookSecretEnc).trim();
          if (secret.length < MIN_BOT_SECRET_LENGTH) return null;
          return { url: stored.webhookUrl.trim(), secret };
        } catch {
          return null;
        }
      }

      const fallback = loadEnvFallback();
      if (
        fallback &&
        fallback.webhookUrl &&
        fallback.webhookSecret.length >= MIN_BOT_SECRET_LENGTH
      ) {
        return { url: fallback.webhookUrl, secret: fallback.webhookSecret };
      }
      return null;
    },
  };
}

export async function testBotWebhookConnection(
  config: BotWebhookRuntimeConfig,
  deps: {
    fetcher?: typeof fetch;
    timeoutMs?: number;
    lookupFn?: Parameters<typeof assertSafeBotWebhookTarget>[1] extends infer T
      ? T extends { lookupFn?: infer F }
        ? F
        : never
      : never;
  } = {},
): Promise<BotWebhookTestResult> {
  const fetcher = deps.fetcher ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 5_000;
  try {
    await assertSafeBotWebhookTarget(config.url, {
      skipDns: Boolean(deps.fetcher && deps.fetcher !== fetch && !deps.lookupFn),
      lookupFn: deps.lookupFn,
    });
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : "Bot Webhook 地址被拦截",
    };
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const rawBody = JSON.stringify({
    event: "ping",
    sentAt: new Date(timestamp * 1000).toISOString(),
  });
  const signature = signCommentWebhook(config.secret, timestamp, rawBody);

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Webhook test timeout")),
    timeoutMs,
  );

  try {
    const response = await fetcher(config.url, {
      method: "POST",
      headers: {
        "content-type": "application/json; charset=utf-8",
        "x-folio-event": "ping",
        "x-folio-timestamp": String(timestamp),
        "x-folio-signature": signature,
      },
      body: rawBody,
      redirect: "error",
      signal: controller.signal,
    });
    const status = response.status;
    await response.body?.cancel().catch(() => {});

    if (response.ok) {
      return {
        ok: true,
        status,
        message: "Webhook 连通且签名验证通过",
      };
    }
    if (status === 401 || status === 403) {
      return {
        ok: false,
        status,
        message: "Webhook 签名校验未通过，请确认两端签名密钥一致",
      };
    }
    return {
      ok: false,
      status,
      message: `Bot Webhook 返回异常状态`,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      status: 0,
      message:
        reason.includes("timeout") || reason.includes("abort")
          ? "连接 doro-bot Webhook 超时，请检查容器网络与端口"
          : "无法连接到 Bot Webhook，请检查地址、容器网络或重定向配置",
    };
  } finally {
    clearTimeout(timer);
  }
}
