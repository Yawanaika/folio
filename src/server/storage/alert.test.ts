import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendOpsAlert } from "./alert";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("sendOpsAlert", () => {
  it("returns zero counts without making network requests when no channel is configured", async () => {
    const fetcher = vi.fn();
    const res = await sendOpsAlert(
      { level: "info", title: "测试通知", message: "无通道" },
      {},
      fetcher as unknown as typeof fetch,
    );
    expect(res).toEqual({ sent: 0, failed: 0 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("delivers Telegram and HMAC-signed Webhook alerts with truncation and redirect:error", async () => {
    const requests: Array<{ url: string; init: RequestInit }> = [];
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init: init ?? {} });
      return new Response("ok", { status: 200 });
    });

    const result = await sendOpsAlert(
      {
        level: "error",
        title: "备份失败",
        message: "磁盘空间不足",
        details: { big: "x".repeat(2000) },
      },
      {
        TELEGRAM_ALERT_BOT_TOKEN: "123:abc/def",
        TELEGRAM_ALERT_CHAT_ID: "-100999",
        ALERT_WEBHOOK_URL: "https://hooks.example.com/ops",
        ALERT_WEBHOOK_SECRET: "mock-alert-signing-key",
      },
      fetcher as unknown as typeof fetch,
    );

    expect(result).toEqual({ sent: 2, failed: 0 });
    expect(requests).toHaveLength(2);

    // Telegram call
    const tg = requests[0]!;
    expect(tg.url).toBe(
      "https://api.telegram.org/bot123%3Aabc%2Fdef/sendMessage",
    );
    expect(tg.init.redirect).toBe("error");
    const tgBody = JSON.parse(String(tg.init.body)) as {
      chat_id: string;
      text: string;
      disable_web_page_preview: boolean;
    };
    expect(tgBody.chat_id).toBe("-100999");
    expect(tgBody.disable_web_page_preview).toBe(true);
    expect(tgBody.text).toContain("[ERROR] 备份失败");
    expect(tgBody.text.length).toBeLessThanOrEqual(4000);

    // Webhook call with valid HMAC signature
    const wh = requests[1]!;
    expect(wh.url).toBe("https://hooks.example.com/ops");
    expect(wh.init.redirect).toBe("error");
    const headers = wh.init.headers as Record<string, string>;
    const rawBody = String(wh.init.body);
    const ts = headers["x-folio-timestamp"];
    const expectedSig = `sha256=${crypto
      .createHmac("sha256", "mock-alert-signing-key")
      .update(`${ts}.${rawBody}`)
      .digest("hex")}`;
    expect(headers["x-folio-signature"]).toBe(expectedSig);
    expect(JSON.parse(rawBody)).toMatchObject({
      source: "folio-ops",
      level: "error",
      title: "备份失败",
    });
  });

  it("tracks mixed channel outcomes and handles HTTP errors, network exceptions, and timeouts", async () => {
    const mixedFetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("ok", { status: 200 }))
      .mockResolvedValueOnce(new Response("bad gateway", { status: 502 }));

    const mixed = await sendOpsAlert(
      { level: "warn", title: "告警", message: "部分失败" },
      {
        TELEGRAM_ALERT_BOT_TOKEN: "tok",
        TELEGRAM_ALERT_CHAT_ID: "123",
        ALERT_WEBHOOK_URL: "https://hooks.example.com/ops",
      },
      mixedFetcher as unknown as typeof fetch,
    );
    expect(mixed).toEqual({ sent: 1, failed: 1 });

    // Omit HMAC signature header when secret is unset
    const whHeaders = (mixedFetcher.mock.calls[1]?.[1]?.headers ?? {}) as Record<
      string,
      string
    >;
    expect(whHeaders["x-folio-signature"]).toBeUndefined();

    // Timeout after 8s counts as failed without throwing
    vi.useFakeTimers();
    const timeoutFetcher = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new Error("aborted"));
          });
        }),
    );

    const pending = sendOpsAlert(
      { level: "error", title: "超时", message: "无响应" },
      { ALERT_WEBHOOK_URL: "https://hooks.example.com/slow" },
      timeoutFetcher as unknown as typeof fetch,
    );
    await vi.advanceTimersByTimeAsync(8_001);
    expect(await pending).toEqual({ sent: 0, failed: 1 });
  });
});
