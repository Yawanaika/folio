import "server-only";
import crypto from "node:crypto";
import { getPublicSiteUrl } from "@/server/env";
import { logError } from "@/server/http/logger";
import { assertSafeBotWebhookTarget } from "@/server/modules/bot/webhook-guard";
import type { CommentWebhookPayload } from "./contracts";

const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_RETRY_DELAYS_MS = [2_000, 6_000];

export interface CommentWebhookConfig {
  url: string;
  secret: string;
  timeoutMs?: number;
  retryDelaysMs?: number[];
}

export interface CommentWebhookDeps {
  fetcher?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  nowSeconds?: () => number;
  lookupFn?: Parameters<typeof assertSafeBotWebhookTarget>[1] extends infer T
    ? T extends { lookupFn?: infer F }
      ? F
      : never
    : never;
}

export interface CommentWebhookDeliveryResult {
  delivered: boolean;
  attempts: number;
  status: number | null;
  error?: string;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function signCommentWebhook(
  secret: string,
  timestampSeconds: number,
  rawBody: string,
): string {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`${timestampSeconds}.${rawBody}`)
    .digest("hex");
  return `sha256=${digest}`;
}

function shouldRetryStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export async function deliverCommentWebhook(
  payload: CommentWebhookPayload,
  config: CommentWebhookConfig,
  deps: CommentWebhookDeps = {},
): Promise<CommentWebhookDeliveryResult> {
  const fetcher = deps.fetcher ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  const nowSeconds = deps.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retryDelays = config.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const maxAttempts = retryDelays.length + 1;
  const rawBody = JSON.stringify(payload);

  try {
    await assertSafeBotWebhookTarget(config.url, {
      skipDns: Boolean(deps.fetcher && deps.fetcher !== fetch && !deps.lookupFn),
      lookupFn: deps.lookupFn,
    });
  } catch (err) {
    return {
      delivered: false,
      attempts: 0,
      status: null,
      error: err instanceof Error ? err.message : "Bot Webhook 地址被拦截",
    };
  }

  let lastStatus: number | null = null;
  let lastError = "";

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const timestamp = nowSeconds();
    const signature = signCommentWebhook(config.secret, timestamp, rawBody);
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error("Bot webhook timeout")),
      timeoutMs,
    );

    try {
      const response = await fetcher(config.url, {
        method: "POST",
        headers: {
          "content-type": "application/json; charset=utf-8",
          "x-folio-event": payload.event,
          "x-folio-delivery-id": payload.deliveryId,
          "x-folio-timestamp": String(timestamp),
          "x-folio-signature": signature,
        },
        body: rawBody,
        redirect: "error",
        signal: controller.signal,
      });
      lastStatus = response.status;
      await response.body?.cancel().catch(() => {});

      if (response.ok) {
        return { delivered: true, attempts: attempt, status: response.status };
      }

      lastError = `HTTP ${response.status}`;
      if (!shouldRetryStatus(response.status) || attempt === maxAttempts) {
        return {
          delivered: false,
          attempts: attempt,
          status: response.status,
          error: lastError,
        };
      }
    } catch (error) {
      lastStatus = null;
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt === maxAttempts) {
        return {
          delivered: false,
          attempts: attempt,
          status: null,
          error: lastError,
        };
      }
    } finally {
      clearTimeout(timer);
    }

    const delayMs = retryDelays[attempt - 1] ?? 2_000;
    if (delayMs > 0) {
      await sleep(delayMs);
    }
  }

  return {
    delivered: false,
    attempts: maxAttempts,
    status: lastStatus,
    error: lastError || "Unknown webhook error",
  };
}

/**
 * Fires a non-blocking webhook notification to doro-bot when a public visitor
 * comment is created and Bot comment push is configured & enabled.
 * Never throws or blocks the visitor HTTP response; silently skips when unconfigured.
 */
export function notifyCommentCreatedAsync(commentId: number): void {
  void (async () => {
    try {
      const [{ getBotService }, { getCommentsService }] = await Promise.all([
        import("@/server/modules/bot"),
        import("./index"),
      ]);
      const webhookConfig = getBotService().getRuntimeWebhookConfig();
      if (!webhookConfig) return;

      const payload = getCommentsService().buildNotificationPayload(
        commentId,
        getPublicSiteUrl(),
      );
      if (!payload) return;

      const result = await deliverCommentWebhook(payload, webhookConfig);
      if (!result.delivered) {
        logError("Failed to deliver comment webhook to bot", result.error, {
          commentId,
          deliveryId: payload.deliveryId,
          attempts: result.attempts,
          status: result.status,
        });
      }
    } catch (error) {
      logError("Unexpected error while notifying bot of comment", error, {
        commentId,
      });
    }
  })();
}
