import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE, TOTP_CHALLENGE_COOKIE } from "@/server/auth/constants";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("/api/auth/login TOTP challenge cookie flow", () => {
  it("completes 2FA login using HttpOnly challenge cookie and clears it on success", async () => {
    const login = vi.fn().mockResolvedValue({
      requiresTotp: false,
      user: { id: 1, username: "admin", displayName: "站长", avatar: "" },
      token: "signed-admin-jwt",
      returnTo: "/admin/posts",
    });

    vi.doMock("@/server/modules/auth", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/auth")>();
      return {
        ...actual,
        getAuthService: () => ({ login }),
      };
    });

    const { POST } = await import("./route");
    const response = await POST(
      new Request("https://blog.example.com/api/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://blog.example.com",
          host: "blog.example.com",
          cookie: `${TOTP_CHALLENGE_COOKIE}=cookie-challenge-jwt`,
        },
        body: JSON.stringify({
          useChallengeCookie: true,
          totpCode: "123456",
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(login).toHaveBeenCalledWith({
      challengeToken: "cookie-challenge-jwt",
      totpCode: "123456",
    });
    const body = (await response.json()) as {
      user: { username: string };
      returnTo: string;
    };
    expect(body.user.username).toBe("admin");
    expect(body.returnTo).toBe("/admin/posts");

    const setCookies = response.headers.getSetCookie();
    expect(
      setCookies.some((c) => c.startsWith(`${ADMIN_COOKIE}=signed-admin-jwt`)),
    ).toBe(true);
    expect(
      setCookies.some(
        (c) =>
          c.startsWith(`${TOTP_CHALLENGE_COOKIE}=;`) &&
          c.includes("Max-Age=0"),
      ),
    ).toBe(true);
  });

  it("rejects cookie-based 2FA submission when challenge cookie is missing", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      new Request("https://blog.example.com/api/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://blog.example.com",
          host: "blog.example.com",
        },
        body: JSON.stringify({
          useChallengeCookie: true,
          totpCode: "123456",
        }),
      }),
    );

    expect(response.status).toBe(401);
  });

  it("clears challenge cookie on DELETE /api/auth/login", async () => {
    const { DELETE } = await import("./route");
    const response = await DELETE(
      new Request("https://blog.example.com/api/auth/login", {
        method: "DELETE",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
        },
      }),
    );

    expect(response.status).toBe(200);
    const setCookies = response.headers.getSetCookie();
    expect(
      setCookies.some(
        (c) =>
          c.startsWith(`${TOTP_CHALLENGE_COOKIE}=;`) &&
          c.includes("Max-Age=0"),
      ),
    ).toBe(true);
  });
});
