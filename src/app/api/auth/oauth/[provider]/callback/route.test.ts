import { afterEach, describe, expect, it, vi } from "vitest";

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
});
