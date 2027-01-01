import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE } from "@/server/auth/constants";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("/api/auth/logout route", () => {
  it("revokes sessions and clears ADMIN_COOKIE on normal logout, rejects cross-origin CSRF, and skips DB write in read-only mode", async () => {
    const getAdminSession = vi.fn().mockResolvedValue({
      id: 7,
      username: "admin",
    });
    const revokeSessions = vi.fn();

    vi.doMock("@/server/auth/guard", () => ({ getAdminSession }));
    vi.doMock("@/server/modules/auth", () => ({
      getAuthService: () => ({ revokeSessions }),
    }));

    const { POST } = await import("./route");

    // Cross-origin CSRF blocked
    const resCsrf = await POST(
      new Request("https://blog.example.com/api/auth/logout", {
        method: "POST",
        headers: {
          origin: "https://evil.example.com",
          host: "blog.example.com",
        },
      }),
    );
    expect(resCsrf.status).toBe(403);
    expect(revokeSessions).not.toHaveBeenCalled();

    // Normal logout revokes active sessions and expires cookie
    const resOk = await POST(
      new Request("https://blog.example.com/api/auth/logout", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
        },
      }),
    );
    expect(resOk.status).toBe(200);
    expect(await resOk.json()).toEqual({ ok: true });
    expect(resOk.headers.get("cache-control")).toBe("no-store");
    expect(revokeSessions).toHaveBeenCalledWith(7);
    expect(
      resOk.headers
        .getSetCookie()
        .some((c) => c.startsWith(`${ADMIN_COOKIE}=;`) && c.includes("Max-Age=0")),
    ).toBe(true);

    // Read-only mode skips DB session revocation while still clearing cookie
    const { env } = await import("@/server/env");
    env.SITE_READ_ONLY = true;
    try {
      const resRo = await POST(
        new Request("https://blog.example.com/api/auth/logout", {
          method: "POST",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
          },
        }),
      );
      expect(resRo.status).toBe(200);
      expect(revokeSessions).toHaveBeenCalledTimes(1);
      expect(
        resRo.headers
          .getSetCookie()
          .some((c) => c.startsWith(`${ADMIN_COOKIE}=;`) && c.includes("Max-Age=0")),
      ).toBe(true);
    } finally {
      env.SITE_READ_ONLY = false;
    }

    // DB error during revocation never blocks cookie clearing
    revokeSessions.mockImplementationOnce(() => {
      throw new Error("SQLITE_BUSY");
    });
    const resFailOpen = await POST(
      new Request("https://blog.example.com/api/auth/logout", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
        },
      }),
    );
    expect(resFailOpen.status).toBe(200);
    expect(
      resFailOpen.headers
        .getSetCookie()
        .some((c) => c.startsWith(`${ADMIN_COOKIE}=;`) && c.includes("Max-Age=0")),
    ).toBe(true);
  });
});
