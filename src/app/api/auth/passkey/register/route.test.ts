import { afterEach, describe, expect, it, vi } from "vitest";
import { WEBAUTHN_CHALLENGE_COOKIE } from "@/server/modules/auth/passkey";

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

describe("/api/auth/passkey/register route", () => {
  it("rejects Bot Bearer/anonymous (401), cross-origin CSRF (403), and read-only mutations (503)", async () => {
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ get: () => undefined }),
      headers: async () =>
        new Headers({ authorization: "Bearer bot-token-rejected" }),
    }));

    const { GET, POST, DELETE } = await import("./route");

    expect(
      (
        await GET(
          new Request("https://blog.example.com/api/auth/passkey/register", {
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
          new Request("https://blog.example.com/api/auth/passkey/register", {
            method: "POST",
            headers: {
              origin: "https://evil.example.com",
              host: "blog.example.com",
              "content-type": "application/json",
            },
            body: JSON.stringify({}),
          }),
        )
      ).status,
    ).toBe(403);

    const { env } = await import("@/server/env");
    env.SITE_READ_ONLY = true;
    try {
      expect(
        (
          await DELETE(
            new Request(
              "https://blog.example.com/api/auth/passkey/register?id=1",
              {
                method: "DELETE",
                headers: {
                  origin: "https://blog.example.com",
                  host: "blog.example.com",
                },
              },
            ),
          )
        ).status,
      ).toBe(503);
    } finally {
      env.SITE_READ_ONLY = false;
    }
  });

  it("handles list/options GET, finishRegistration POST with server-derived origins, and DELETE validation", async () => {
    const listForUser = vi.fn().mockReturnValue([
      { id: 10, label: "MacBook TouchID", createdAt: "2027-01-01T00:00:00Z" },
    ]);
    const beginRegistration = vi.fn().mockReturnValue({
      options: { challenge: "reg-challenge-b64", rp: { id: "blog.example.com" } },
      cookie: `${WEBAUTHN_CHALLENGE_COOKIE}=signed-reg-cookie; Path=/; HttpOnly; SameSite=Lax; Max-Age=300`,
    });
    const finishRegistration = vi.fn().mockReturnValue({
      id: 11,
      label: "YubiKey 5",
    });
    const deleteCredential = vi.fn();

    vi.doMock("@/server/auth/guard", () => ({
      requireAdminSession: vi.fn().mockResolvedValue(MOCK_ADMIN),
    }));
    vi.doMock("@/server/modules/settings", () => ({
      getSettingsService: () => ({
        getPublic: () => ({ title: "Folio Blog" }),
      }),
    }));
    vi.doMock("@/server/modules/auth/passkey", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/auth/passkey")>();
      return {
        ...actual,
        getPasskeyService: () => ({
          listForUser,
          beginRegistration,
          finishRegistration,
          deleteCredential,
        }),
      };
    });

    const { GET, POST, DELETE } = await import("./route");

    // List existing passkeys
    const resList = await GET(
      new Request("https://blog.example.com/api/auth/passkey/register", {
        headers: { host: "blog.example.com" },
      }),
    );
    expect(resList.status).toBe(200);
    expect(await resList.json()).toEqual({
      items: [
        { id: 10, label: "MacBook TouchID", createdAt: "2027-01-01T00:00:00Z" },
      ],
    });

    // Request registration challenge options
    const resOpts = await GET(
      new Request(
        "https://blog.example.com/api/auth/passkey/register?options=1",
        {
          headers: { host: "blog.example.com" },
        },
      ),
    );
    expect(resOpts.status).toBe(200);
    expect(resOpts.headers.get("cache-control")).toBe("no-store");
    expect(
      resOpts.headers
        .getSetCookie()
        .some((c) => c.startsWith(`${WEBAUTHN_CHALLENGE_COOKIE}=signed-reg-cookie`)),
    ).toBe(true);
    expect(beginRegistration).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 1,
        rpId: "blog.example.com",
        rpName: "Folio Blog",
      }),
    );

    // Finish registration verifies allowedOrigins derived from host/config & clears challenge cookie
    const resFinish = await POST(
      new Request("https://blog.example.com/api/auth/passkey/register", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
          cookie: `${WEBAUTHN_CHALLENGE_COOKIE}=signed-reg-cookie`,
          "x-real-ip": "203.0.113.80",
        },
        body: JSON.stringify({
          label: "YubiKey 5",
          attestationObject: "attestation-object-payload-123456",
          clientDataJSON: "client-data-json-payload-123456",
          transports: ["usb"],
        }),
      }),
    );
    expect(resFinish.status).toBe(200);
    expect(await resFinish.json()).toEqual({ id: 11, label: "YubiKey 5" });
    expect(finishRegistration).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 1,
        label: "YubiKey 5",
        challengeCookieRaw: "signed-reg-cookie",
      }),
    );
    const finishCallArg = finishRegistration.mock.calls[0]?.[0] as {
      allowedOrigins: Set<string>;
    };
    expect(finishCallArg.allowedOrigins.has("https://blog.example.com")).toBe(
      true,
    );
    expect(
      resFinish.headers
        .getSetCookie()
        .some(
          (c) =>
            c.startsWith(`${WEBAUTHN_CHALLENGE_COOKIE}=;`) &&
            c.includes("Max-Age=0"),
        ),
    ).toBe(true);

    // DELETE rejects invalid ID and deletes valid ID
    const resBadId = await DELETE(
      new Request(
        "https://blog.example.com/api/auth/passkey/register?id=abc",
        {
          method: "DELETE",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "x-real-ip": "203.0.113.81",
          },
        },
      ),
    );
    expect(resBadId.status).toBe(400);

    const resDel = await DELETE(
      new Request("https://blog.example.com/api/auth/passkey/register?id=11", {
        method: "DELETE",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "x-real-ip": "203.0.113.82",
        },
      }),
    );
    expect(resDel.status).toBe(200);
    expect(deleteCredential).toHaveBeenCalledWith(1, 11);
  });
});
