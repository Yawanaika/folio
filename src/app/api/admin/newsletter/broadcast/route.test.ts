import { afterEach, describe, expect, it, vi } from "vitest";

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

describe("/api/admin/newsletter/broadcast route", () => {
  it("rejects Bot Bearer/anonymous (401), cross-origin CSRF (403), and read-only mode (503)", async () => {
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ get: () => undefined }),
      headers: async () =>
        new Headers({ authorization: "Bearer bot-token-not-allowed" }),
    }));

    const { POST } = await import("./route");

    expect(
      (
        await POST(
          new Request("https://blog.example.com/api/admin/newsletter/broadcast", {
            method: "POST",
            headers: {
              origin: "https://evil.example.com",
              host: "blog.example.com",
              "content-type": "application/json",
            },
            body: JSON.stringify({ postId: 1 }),
          }),
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await POST(
          new Request("https://blog.example.com/api/admin/newsletter/broadcast", {
            method: "POST",
            headers: {
              origin: "https://blog.example.com",
              host: "blog.example.com",
              authorization: "Bearer bot-token-not-allowed",
              "content-type": "application/json",
            },
            body: JSON.stringify({ postId: 1 }),
          }),
        )
      ).status,
    ).toBe(401);

    const { env } = await import("@/server/env");
    env.SITE_READ_ONLY = true;
    try {
      expect(
        (
          await POST(
            new Request(
              "https://blog.example.com/api/admin/newsletter/broadcast",
              {
                method: "POST",
                headers: {
                  origin: "https://blog.example.com",
                  host: "blog.example.com",
                  "content-type": "application/json",
                },
                body: JSON.stringify({ postId: 1 }),
              },
            ),
          )
        ).status,
      ).toBe(503);
    } finally {
      env.SITE_READ_ONLY = false;
    }
  });

  it("validates payload (post vs custom mode) and dispatches broadcastPost on authenticated admin session", async () => {
    const broadcastPost = vi.fn().mockResolvedValue({
      id: 9,
      postId: 3,
      subject: "新文章推送",
      recipientCount: 12,
      sentCount: 12,
      failedCount: 0,
      createdAt: "2027-01-01T00:00:00.000Z",
    });

    vi.doMock("@/server/auth/guard", () => ({
      requireAdminSession: vi.fn().mockResolvedValue(MOCK_ADMIN),
    }));
    vi.doMock("@/server/modules/newsletter", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@/server/modules/newsletter")>();
      return {
        ...actual,
        getNewsletterService: () => ({ broadcastPost }),
      };
    });

    const { POST } = await import("./route");

    // Custom mode without subject/body rejected with 422
    const resInvalid = await POST(
      new Request("https://blog.example.com/api/admin/newsletter/broadcast", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
          "x-real-ip": "203.0.113.110",
        },
        body: JSON.stringify({ mode: "custom", customSubject: "" }),
      }),
    );
    expect(resInvalid.status).toBe(422);
    expect(broadcastPost).not.toHaveBeenCalled();

    // Valid post broadcast dispatches to service
    const resOk = await POST(
      new Request("https://blog.example.com/api/admin/newsletter/broadcast", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
          "x-real-ip": "203.0.113.111",
        },
        body: JSON.stringify({
          mode: "post",
          postId: 3,
          introNote: "本月更新",
        }),
      }),
    );
    expect(resOk.status).toBe(200);
    expect(await resOk.json()).toMatchObject({
      id: 9,
      recipientCount: 12,
      sentCount: 12,
    });
    expect(broadcastPost).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "post",
        postId: 3,
        introNote: "本月更新",
      }),
    );
  });
});
