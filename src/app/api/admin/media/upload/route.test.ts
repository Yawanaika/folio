import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_MEDIA_BYTES } from "@/server/storage/image";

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

describe("/api/admin/media/upload route", () => {
  it("enforces same-origin CSRF, read-only guard, and admin auth", async () => {
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ get: () => undefined }),
      headers: async () => new Headers(),
    }));

    const { POST } = await import("./route");

    // Cross-origin browser request blocked
    const resCsrf = await POST(
      new Request("https://blog.example.com/api/admin/media/upload", {
        method: "POST",
        headers: {
          origin: "https://evil.example.com",
          host: "blog.example.com",
        },
      }),
    );
    expect(resCsrf.status).toBe(403);

    // Anonymous rejected with 401
    const resUnauth = await POST(
      new Request("https://blog.example.com/api/admin/media/upload", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "x-real-ip": "203.0.113.90",
        },
      }),
    );
    expect(resUnauth.status).toBe(401);

    // Read-only mode blocks uploads with 503
    const { env } = await import("@/server/env");
    env.SITE_READ_ONLY = true;
    try {
      const resRo = await POST(
        new Request("https://blog.example.com/api/admin/media/upload", {
          method: "POST",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
          },
        }),
      );
      expect(resRo.status).toBe(503);
    } finally {
      env.SITE_READ_ONLY = false;
    }
  });

  it("validates Content-Type, Content-Length pre-check, missing/empty file, and forwards buffer + isBlurred", async () => {
    const uploadMedia = vi.fn().mockResolvedValue({
      id: 42,
      url: "/m/uploads/demo.webp",
      isBlurred: true,
    });
    vi.doMock("@/server/auth/guard", () => ({
      requireAdmin: vi.fn().mockResolvedValue(MOCK_ADMIN),
    }));
    vi.doMock("@/server/modules/media", () => ({
      getMediaService: () => ({ uploadMedia }),
    }));

    const { POST } = await import("./route");

    // Non-multipart rejected (400)
    const resJson = await POST(
      new Request("https://blog.example.com/api/admin/media/upload", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "content-type": "application/json",
          "x-real-ip": "203.0.113.91",
        },
        body: "{}",
      }),
    );
    expect(resJson.status).toBe(400);

    // Declared Content-Length exceeding 50MB + 2MB overhead rejected upfront (413)
    const resTooBig = await POST(
      new Request("https://blog.example.com/api/admin/media/upload", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "content-type": "multipart/form-data; boundary=----test",
          "content-length": String(MAX_MEDIA_BYTES + 3 * 1024 * 1024),
          "x-real-ip": "203.0.113.92",
        },
        body: "------test--",
      }),
    );
    expect(resTooBig.status).toBe(413);

    // Missing file field rejected (400)
    const missingForm = new FormData();
    missingForm.set("isBlurred", "1");
    const resMissing = await POST(
      new Request("https://blog.example.com/api/admin/media/upload", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "x-real-ip": "203.0.113.93",
        },
        body: missingForm,
      }),
    );
    expect(resMissing.status).toBe(400);

    // Empty file rejected (400)
    const emptyForm = new FormData();
    emptyForm.set("file", new File([], "empty.png", { type: "image/png" }));
    const resEmpty = await POST(
      new Request("https://blog.example.com/api/admin/media/upload", {
        method: "POST",
        headers: {
          origin: "https://blog.example.com",
          host: "blog.example.com",
          "x-real-ip": "203.0.113.94",
        },
        body: emptyForm,
      }),
    );
    expect(resEmpty.status).toBe(400);

    // Valid multipart upload (also verifies server-to-server Bot Bearer request without Origin passes)
    const okForm = new FormData();
    okForm.set(
      "file",
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "pic.png", {
        type: "image/png",
      }),
    );
    okForm.set("isBlurred", "true");
    const resOk = await POST(
      new Request("https://blog.example.com/api/admin/media/upload", {
        method: "POST",
        headers: {
          host: "blog.example.com",
          authorization: "Bearer server-bot-token",
          "x-real-ip": "203.0.113.95",
        },
        body: okForm,
      }),
    );
    expect(resOk.status).toBe(201);
    expect(await resOk.json()).toEqual({
      id: 42,
      url: "/m/uploads/demo.webp",
      isBlurred: true,
    });
    expect(uploadMedia).toHaveBeenCalledWith(
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      { isBlurred: true },
    );
  });
});
