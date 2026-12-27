import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE } from "@/server/auth/constants";
import { WEBAUTHN_CHALLENGE_COOKIE } from "@/server/modules/auth/passkey";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("/api/auth/passkey/login route", () => {
  it("issues challenge options and HttpOnly challenge cookie on GET", async () => {
    const beginAuthentication = vi.fn().mockReturnValue({
      options: { challenge: "mock-challenge-b64url", rpId: "blog.example.com" },
      cookie: `${WEBAUTHN_CHALLENGE_COOKIE}=signed-challenge; Path=/; HttpOnly; SameSite=Lax; Max-Age=300`,
    });

    vi.doMock("@/server/modules/auth/passkey", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/auth/passkey")>();
      return {
        ...actual,
        getPasskeyService: () => ({ beginAuthentication }),
      };
    });

    const { GET } = await import("./route");
    const res = await GET(
      new Request("https://blog.example.com/api/auth/passkey/login", {
        headers: {
          host: "blog.example.com",
          "x-real-ip": "203.0.113.10",
        },
      }),
    );

    expect(res.status).toBe(200);
    expect(beginAuthentication).toHaveBeenCalledTimes(1);
    const body = (await res.json()) as {
      options: { challenge: string };
    };
    expect(body.options.challenge).toBe("mock-challenge-b64url");
    expect(
      res.headers
        .getSetCookie()
        .some(
          (c) =>
            c.startsWith(`${WEBAUTHN_CHALLENGE_COOKIE}=signed-challenge`) &&
            c.includes("HttpOnly"),
        ),
    ).toBe(true);
  });

  it("sets ADMIN_COOKIE and clears challenge cookie on verified POST", async () => {
    const finishAuthentication = vi.fn().mockResolvedValue({
      user: { id: 1, username: "admin", displayName: "站长", avatar: "" },
      token: "signed-passkey-admin-jwt",
    });

    vi.doMock("@/server/modules/auth/passkey", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/auth/passkey")>();
      return {
        ...actual,
        getPasskeyService: () => ({ finishAuthentication }),
      };
    });

    const { POST } = await import("./route");
    const res = await POST(
      new Request("https://blog.example.com/api/auth/passkey/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://blog.example.com",
          host: "blog.example.com",
          cookie: `${WEBAUTHN_CHALLENGE_COOKIE}=valid-challenge-cookie`,
          "x-real-ip": "203.0.113.11",
        },
        body: JSON.stringify({
          credentialId: "cred-id-1234",
          authenticatorData: "auth-data-1234567890",
          clientDataJSON: "client-data-1234567890",
          signature: "sig-data-1234567890",
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(finishAuthentication).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialId: "cred-id-1234",
        challengeCookieRaw: "valid-challenge-cookie",
      }),
    );
    const setCookies = res.headers.getSetCookie();
    expect(
      setCookies.some((c) =>
        c.startsWith(`${ADMIN_COOKIE}=signed-passkey-admin-jwt`),
      ),
    ).toBe(true);
    expect(
      setCookies.some(
        (c) =>
          c.startsWith(`${WEBAUTHN_CHALLENGE_COOKIE}=;`) &&
          c.includes("Max-Age=0"),
      ),
    ).toBe(true);
  });

  it("rejects failed verification without issuing ADMIN_COOKIE", async () => {
    vi.resetModules();
    const { errors } = await import("@/server/http/errors");
    const finishAuthentication = vi
      .fn()
      .mockRejectedValue(errors.unauthorized("Passkey 验证失败"));

    vi.doMock("@/server/modules/auth/passkey", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/auth/passkey")>();
      return {
        ...actual,
        getPasskeyService: () => ({ finishAuthentication }),
      };
    });

    const { POST } = await import("./route");
    const res = await POST(
      new Request("https://blog.example.com/api/auth/passkey/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "x-real-ip": "203.0.113.12",
        },
        body: JSON.stringify({
          credentialId: "cred-id-1234",
          authenticatorData: "auth-data-1234567890",
          clientDataJSON: "client-data-1234567890",
          signature: "sig-data-1234567890",
        }),
      }),
    );

    expect(res.status).toBe(401);
    expect(
      res.headers
        .getSetCookie()
        .some((c) => c.startsWith(`${ADMIN_COOKIE}=`)),
    ).toBe(false);
  });
});
