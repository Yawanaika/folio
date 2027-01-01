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

describe("/api/auth/totp route", () => {
  it("rejects Bot Bearer/anonymous requests (401), CSRF (403), and read-only writes (503)", async () => {
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ get: () => undefined }),
      headers: async () =>
        new Headers({ authorization: "Bearer bot-token-rejected" }),
    }));

    const { GET, POST } = await import("./route");

    expect(
      (
        await GET(
          new Request("https://blog.example.com/api/auth/totp", {
            headers: {
              host: "blog.example.com",
              authorization: "Bearer bot-token-rejected",
            },
          }),
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await POST(
          new Request("https://blog.example.com/api/auth/totp", {
            method: "POST",
            headers: {
              origin: "https://evil.example.com",
              host: "blog.example.com",
              "content-type": "application/json",
            },
            body: JSON.stringify({ action: "setup" }),
          }),
        )
      ).status,
    ).toBe(403);

    const { env } = await import("@/server/env");
    env.SITE_READ_ONLY = true;
    try {
      expect(
        (
          await POST(
            new Request("https://blog.example.com/api/auth/totp", {
              method: "POST",
              headers: {
                origin: "https://blog.example.com",
                host: "blog.example.com",
                "content-type": "application/json",
              },
              body: JSON.stringify({ action: "setup" }),
            }),
          )
        ).status,
      ).toBe(503);
    } finally {
      env.SITE_READ_ONLY = false;
    }
  });

  it("handles GET status and POST setup/enable/disable/regenerate_recovery with cookie rotation", async () => {
    const getTotpStatus = vi
      .fn()
      .mockReturnValue({ enabled: true, recoveryCodesRemaining: 8 });
    const beginTotpSetup = vi.fn().mockReturnValue({
      secret: "MOCKBASE32SECRET2222",
      otpAuthUri: "otpauth://totp/MyFolio:admin?secret=MOCKBASE32SECRET2222",
      issuer: "MyFolio",
      accountName: "admin",
    });
    const enableTotp = vi.fn().mockResolvedValue({
      recoveryCodes: ["AAAA-1111", "BBBB-2222"],
      token: "jwt-after-enable",
    });
    const disableTotp = vi.fn().mockResolvedValue({
      token: "jwt-after-disable",
    });
    const regenerateRecoveryCodes = vi.fn().mockResolvedValue({
      recoveryCodes: ["CCCC-3333", "DDDD-4444"],
    });

    vi.doMock("@/server/auth/guard", () => ({
      requireAdminSession: vi.fn().mockResolvedValue(MOCK_ADMIN),
    }));
    vi.doMock("@/server/modules/settings", () => ({
      getSettingsService: () => ({
        getPublic: () => ({ title: "MyFolio" }),
      }),
    }));
    vi.doMock("@/server/modules/auth", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/auth")>();
      return {
        ...actual,
        getAuthService: () => ({
          getTotpStatus,
          beginTotpSetup,
          enableTotp,
          disableTotp,
          regenerateRecoveryCodes,
        }),
      };
    });

    const { GET, POST } = await import("./route");

    const resGet = await GET(
      new Request("https://blog.example.com/api/auth/totp", {
        headers: { host: "blog.example.com" },
      }),
    );
    expect(resGet.status).toBe(200);
    expect(await resGet.json()).toEqual({
      enabled: true,
      recoveryCodesRemaining: 8,
    });

    const postAction = (body: unknown, ip: string) =>
      POST(
        new Request("https://blog.example.com/api/auth/totp", {
          method: "POST",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
            "x-real-ip": ip,
          },
          body: JSON.stringify(body),
        }),
      );

    // setup
    const resSetup = await postAction({ action: "setup" }, "203.0.113.70");
    expect(resSetup.status).toBe(200);
    expect(beginTotpSetup).toHaveBeenCalledWith(1, "MyFolio");

    // enable rotates ADMIN_COOKIE and returns recoveryCodes
    const resEnable = await postAction(
      {
        action: "enable",
        secret: "MOCKBASE32SECRET2222",
        code: "123456",
        currentPassword: "test-password-placeholder",
      },
      "203.0.113.71",
    );
    expect(resEnable.status).toBe(200);
    expect(resEnable.headers.get("cache-control")).toBe("no-store");
    expect(await resEnable.json()).toEqual({
      enabled: true,
      recoveryCodes: ["AAAA-1111", "BBBB-2222"],
    });
    expect(
      resEnable.headers
        .getSetCookie()
        .some((c) => c.startsWith(`${ADMIN_COOKIE}=jwt-after-enable`)),
    ).toBe(true);

    // disable rotates ADMIN_COOKIE
    const resDisable = await postAction(
      {
        action: "disable",
        currentPassword: "StrongPassword123!",
        code: "123456",
      },
      "203.0.113.72",
    );
    expect(resDisable.status).toBe(200);
    expect(await resDisable.json()).toEqual({ enabled: false });
    expect(
      resDisable.headers
        .getSetCookie()
        .some((c) => c.startsWith(`${ADMIN_COOKIE}=jwt-after-disable`)),
    ).toBe(true);

    // regenerate_recovery
    const resRegen = await postAction(
      {
        action: "regenerate_recovery",
        currentPassword: "StrongPassword123!",
        code: "654321",
      },
      "203.0.113.73",
    );
    expect(resRegen.status).toBe(200);
    expect(resRegen.headers.get("cache-control")).toBe("no-store");
    expect(await resRegen.json()).toEqual({
      recoveryCodes: ["CCCC-3333", "DDDD-4444"],
    });
  });
});
