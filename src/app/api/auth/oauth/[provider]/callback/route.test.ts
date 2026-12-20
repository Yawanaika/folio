import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_COOKIE,
  OAUTH_STATE_COOKIE,
  TOTP_CHALLENGE_COOKIE,
} from "@/server/auth/constants";
import { signOAuthStateToken } from "@/server/auth/session";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("GET /api/auth/oauth/[provider]/callback", () => {
  it("rejects privileged Telegram admin-binding via GET to prevent CSRF", async () => {
    const completeTelegramAuth = vi.fn();
    vi.doMock("@/server/modules/oauth", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/oauth")>();
      return {
        ...actual,
        getOAuthService: () => ({ completeTelegramAuth }),
      };
    });

    const { GET } = await import("./route");
    const response = await GET(
      new Request(
        "https://blog.example.com/api/auth/oauth/telegram/callback?intent=bind_admin&id=12345&auth_date=1700000000&hash=" +
          "a".repeat(64),
      ),
      { params: Promise.resolve({ provider: "telegram" }) },
    );

    expect(response.status).toBe(302);
    expect(completeTelegramAuth).not.toHaveBeenCalled();
    const location = response.headers.get("location") ?? "";
    expect(location).toContain("oauth_error=");
  });

  it("blocks open redirect payloads using control characters in returnTo", async () => {
    const { sanitizeReturnTo } = await import("@/server/modules/oauth");
    expect(sanitizeReturnTo("/\t/evil.com", "/")).toBe("/");
    expect(sanitizeReturnTo("/\n/evil.com", "/")).toBe("/");
    expect(sanitizeReturnTo("/\\evil.com", "/")).toBe("/");
    expect(sanitizeReturnTo("//evil.com", "/")).toBe("/");
    expect(sanitizeReturnTo("/posts/hello?a=1#top", "/")).toBe(
      "/posts/hello?a=1#top",
    );
  });

  it("sets HttpOnly TOTP challenge cookie without admin session cookie when OAuth admin login requires 2FA", async () => {
    const completeOAuthCallback = vi.fn().mockResolvedValue({
      intent: "admin",
      requiresTotp: true,
      adminUser: { id: 1, username: "admin", displayName: "站长" },
      challengeToken: "signed-totp-challenge-jwt",
      provider: "github",
      returnTo: "/admin/posts",
    });

    vi.doMock("@/server/auth/guard", () => ({
      getAdminSession: vi.fn().mockResolvedValue(null),
    }));
    vi.doMock("@/server/modules/oauth", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/oauth")>();
      return {
        ...actual,
        getOAuthService: () => ({ completeOAuthCallback }),
      };
    });

    const stateToken = await signOAuthStateToken({
      nonce: "nonce-2fa",
      provider: "github",
      intent: "admin",
      returnTo: "/admin/posts",
    });

    const { GET } = await import("./route");
    const response = await GET(
      new Request(
        "https://blog.example.com/api/auth/oauth/github/callback?code=gh-code&state=nonce-2fa",
        {
          headers: {
            cookie: `${OAUTH_STATE_COOKIE}=${encodeURIComponent(stateToken)}`,
          },
        },
      ),
      { params: Promise.resolve({ provider: "github" }) },
    );

    expect(response.status).toBe(302);
    const location = response.headers.get("location") ?? "";
    expect(location).toMatch(/\/admin\/login$/);
    expect(location).not.toContain("signed-totp-challenge-jwt");

    const setCookies = response.headers.getSetCookie();
    expect(
      setCookies.some(
        (c) =>
          c.startsWith(`${TOTP_CHALLENGE_COOKIE}=signed-totp-challenge-jwt`) &&
          c.includes("HttpOnly"),
      ),
    ).toBe(true);
    expect(setCookies.some((c) => c.startsWith(`${ADMIN_COOKIE}=`))).toBe(
      false,
    );
  });

  it("returns requiresTotp JSON and challenge cookie on Telegram POST admin login when 2FA is enabled", async () => {
    const completeTelegramAuth = vi.fn().mockResolvedValue({
      intent: "admin",
      requiresTotp: true,
      adminUser: { id: 1, username: "admin", displayName: "站长" },
      challengeToken: "signed-tg-challenge-jwt",
      provider: "telegram",
      returnTo: "/admin",
    });

    vi.doMock("@/server/auth/guard", () => ({
      getAdminSession: vi.fn().mockResolvedValue(null),
    }));
    vi.doMock("@/server/modules/oauth", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/oauth")>();
      return {
        ...actual,
        getOAuthService: () => ({ completeTelegramAuth }),
      };
    });

    const { POST } = await import("./route");
    const response = await POST(
      new Request(
        "https://blog.example.com/api/auth/oauth/telegram/callback",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://blog.example.com",
            host: "blog.example.com",
          },
          body: JSON.stringify({
            intent: "admin",
            returnTo: "/admin",
            payload: {
              id: 12345,
              first_name: "Owner",
              auth_date: 1700000000,
              hash: "a".repeat(64),
            },
          }),
        },
      ),
      { params: Promise.resolve({ provider: "telegram" }) },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      requiresTotp: boolean;
      provider: string;
      providerLabel: string;
    };
    expect(body.ok).toBe(true);
    expect(body.requiresTotp).toBe(true);
    expect(body.provider).toBe("telegram");
    expect(body.providerLabel).toBe("Telegram");

    const setCookies = response.headers.getSetCookie();
    expect(
      setCookies.some(
        (c) =>
          c.startsWith(`${TOTP_CHALLENGE_COOKIE}=signed-tg-challenge-jwt`) &&
          c.includes("HttpOnly"),
      ),
    ).toBe(true);
    expect(setCookies.some((c) => c.startsWith(`${ADMIN_COOKIE}=`))).toBe(
      false,
    );
  });
});
