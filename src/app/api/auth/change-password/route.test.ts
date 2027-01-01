import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE } from "@/server/auth/constants";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

const MOCK_ADMIN = {
  id: 1,
  username: "admin",
  displayName: "站长",
  avatar: "",
  isAdmin: true,
  tokenVersion: 1,
};

describe("/api/auth/change-password route", () => {
  it("rejects anonymous/Bot Bearer requests (401), cross-origin CSRF (403), read-only mode (503), and short passwords (422)", async () => {
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ get: () => undefined }),
      headers: async () =>
        new Headers({ authorization: "Bearer bot-token-not-allowed" }),
    }));

    const { POST } = await import("./route");

    // Cross-origin rejected before auth
    const resCsrf = await POST(
      new Request("https://blog.example.com/api/auth/change-password", {
        method: "POST",
        headers: {
          origin: "https://evil.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          currentPassword: "old-password-123",
          newPassword: "new-password-12345",
        }),
      }),
    );
    expect(resCsrf.status).toBe(403);

    // Bot Bearer without session cookie rejected with 401
    const resBot = await POST(
      new Request("https://blog.example.com/api/auth/change-password", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          authorization: "Bearer bot-token-not-allowed",
          "content-type": "application/json",
          "x-real-ip": "203.0.113.60",
        },
        body: JSON.stringify({
          currentPassword: "old-password-123",
          newPassword: "new-password-12345",
        }),
      }),
    );
    expect(resBot.status).toBe(401);

    // Read-only mode blocks password changes with 503
    const { env } = await import("@/server/env");
    env.SITE_READ_ONLY = true;
    try {
      const resRo = await POST(
        new Request("https://blog.example.com/api/auth/change-password", {
          method: "POST",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            currentPassword: "old-password-123",
            newPassword: "new-password-12345",
          }),
        }),
      );
      expect(resRo.status).toBe(503);
    } finally {
      env.SITE_READ_ONLY = false;
    }
  });

  it("rotates ADMIN_COOKIE with no-store on valid password change and rejects weak newPassword", async () => {
    const changePassword = vi.fn().mockResolvedValue({ token: "rotated-jwt" });
    vi.doMock("@/server/auth/guard", () => ({
      requireAdminSession: vi.fn().mockResolvedValue(MOCK_ADMIN),
    }));
    vi.doMock("@/server/modules/auth", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/auth")>();
      return {
        ...actual,
        getAuthService: () => ({ changePassword }),
      };
    });

    const { POST } = await import("./route");

    const resWeak = await POST(
      new Request("https://blog.example.com/api/auth/change-password", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
          "x-real-ip": "203.0.113.61",
        },
        body: JSON.stringify({
          currentPassword: "old-password-123",
          newPassword: "short",
        }),
      }),
    );
    expect(resWeak.status).toBe(422);
    expect(changePassword).not.toHaveBeenCalled();

    const resOk = await POST(
      new Request("https://blog.example.com/api/auth/change-password", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
          "x-real-ip": "203.0.113.62",
        },
        body: JSON.stringify({
          currentPassword: "OldStrongPassword123!",
          newPassword: "NewStrongPassword456!",
        }),
      }),
    );
    expect(resOk.status).toBe(200);
    expect(await resOk.json()).toEqual({ ok: true });
    expect(resOk.headers.get("cache-control")).toBe("no-store");
    expect(
      resOk.headers
        .getSetCookie()
        .some((c) => c.startsWith(`${ADMIN_COOKIE}=rotated-jwt`)),
    ).toBe(true);
    expect(changePassword).toHaveBeenCalledWith(1, {
      currentPassword: "OldStrongPassword123!",
      newPassword: "NewStrongPassword456!",
    });
  });
});
