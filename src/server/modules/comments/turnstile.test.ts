import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/server/http/errors";
import { verifyTurnstileToken } from "./turnstile";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("verifyTurnstileToken", () => {
  it("rejects empty or whitespace-only tokens without calling upstream", async () => {
    const fetcher = vi.fn();
    await expect(
      verifyTurnstileToken(
        { secretKey: "secret-key", token: "   " },
        fetcher as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining("人机验证"),
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sends form-encoded verification request with redirect:error and optional remoteIp", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    await verifyTurnstileToken(
      {
        secretKey: "ts-secret",
        token: "  tok-abc-123  ",
        remoteIp: "203.0.113.9",
      },
      fetcher as unknown as typeof fetch,
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.redirect).toBe("error");
    const body = new URLSearchParams(String(calls[0]?.init?.body ?? ""));
    expect(body.get("secret")).toBe("ts-secret");
    expect(body.get("response")).toBe("tok-abc-123");
    expect(body.get("remoteip")).toBe("203.0.113.9");

    // Omits remoteip when unknown
    await verifyTurnstileToken(
      {
        secretKey: "ts-secret",
        token: "tok-no-ip",
        remoteIp: "unknown",
      },
      fetcher as unknown as typeof fetch,
    );
    const body2 = new URLSearchParams(String(calls[1]?.init?.body ?? ""));
    expect(body2.has("remoteip")).toBe(false);
  });

  it("throws 422 validation error when siteverify returns success=false", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: false,
            "error-codes": ["invalid-input-response"],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );

    await expect(
      verifyTurnstileToken(
        { secretKey: "ts-secret", token: "bad-token" },
        fetcher as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining("人机验证未通过"),
    });
  });

  it("throws 502 upstream error on non-2xx HTTP status, invalid JSON, network failure, and timeout", async () => {
    const httpErrFetcher = vi.fn(
      async () => new Response("bad gateway", { status: 503 }),
    );
    await expect(
      verifyTurnstileToken(
        { secretKey: "ts-secret", token: "tok" },
        httpErrFetcher as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("HTTP 503"),
    });

    const badJsonFetcher = vi.fn(
      async () => new Response("<html>not json</html>", { status: 200 }),
    );
    await expect(
      verifyTurnstileToken(
        { secretKey: "ts-secret", token: "tok" },
        badJsonFetcher as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("人机验证请求失败"),
    });

    const netErrFetcher = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(
      verifyTurnstileToken(
        { secretKey: "ts-secret", token: "tok" },
        netErrFetcher as unknown as typeof fetch,
      ),
    ).rejects.toBeInstanceOf(AppError);

    // Timeout aborts via AbortController after 6000ms
    vi.useFakeTimers();
    const hangingFetcher = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new Error("aborted"));
          });
        }),
    );
    const pending = verifyTurnstileToken(
      { secretKey: "ts-secret", token: "tok" },
      hangingFetcher as unknown as typeof fetch,
    );
    const expectation = expect(pending).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("人机验证请求失败"),
    });
    await vi.advanceTimersByTimeAsync(6_001);
    await expectation;
  });
});
