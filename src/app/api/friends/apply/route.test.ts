import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { siteSetting } from "@/server/db/schema";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("/api/friends/apply route", () => {
  it("enforces CSRF, read-only guard, schema validation, Turnstile verification, and duplicate domain conflict", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    const verifyTurnstileToken = vi.fn();

    try {
      // Enable Turnstile moderation + secret
      const now = new Date();
      db.insert(siteSetting)
        .values({
          key: "private.comment.moderation",
          valueJson: {
            turnstileEnabled: true,
            turnstileSiteKey: "mock-turnstile-site-key",
          },
          updatedAt: now,
        })
        .run();

      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return { ...actual, getDb: () => db, getSqlite: () => sqlite };
      });
      vi.doMock("@/server/modules/comments", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/modules/comments")>();
        return {
          ...actual,
          createCommentMailerStore: () => ({
            getRuntimeTurnstileSecret: () => "ts-runtime-secret",
          }),
          verifyTurnstileToken,
        };
      });
      vi.doMock("@/server/modules/bot", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/modules/bot")>();
        return {
          ...actual,
          getBotService: () => ({
            getRuntimeWebhookConfig: () => null,
          }),
        };
      });

      const { POST } = await import("./route");
      const { errors } = await import("@/server/http/errors");

      const validBody = {
        name: "友邻小站",
        url: "https://friend.example.org",
        description: "记录技术与生活",
        applicantEmail: "hi@friend.example.org",
        turnstileToken: "good-turnstile-token",
      };

      // Cross-origin CSRF rejected (403)
      const resCsrf = await POST(
        new Request("https://blog.example.com/api/friends/apply", {
          method: "POST",
          headers: {
            origin: "https://evil.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
          },
          body: JSON.stringify(validBody),
        }),
      );
      expect(resCsrf.status).toBe(403);

      // Read-only mode rejected (503)
      const { env } = await import("@/server/env");
      env.SITE_READ_ONLY = true;
      try {
        const resRo = await POST(
          new Request("https://blog.example.com/api/friends/apply", {
            method: "POST",
            headers: {
              origin: "https://blog.example.com",
              host: "blog.example.com",
              "content-type": "application/json",
            },
            body: JSON.stringify(validBody),
          }),
        );
        expect(resRo.status).toBe(503);
      } finally {
        env.SITE_READ_ONLY = false;
      }

      // Invalid URL scheme rejected (422)
      const resBadUrl = await POST(
        new Request("https://blog.example.com/api/friends/apply", {
          method: "POST",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
            "x-real-ip": "203.0.113.101",
          },
          body: JSON.stringify({ ...validBody, url: "javascript:alert(1)" }),
        }),
      );
      expect(resBadUrl.status).toBe(422);

      // Failed Turnstile blocks application creation (422)
      verifyTurnstileToken.mockRejectedValueOnce(
        errors.validation("人机验证未通过，请刷新后重试"),
      );
      const resTsFail = await POST(
        new Request("https://blog.example.com/api/friends/apply", {
          method: "POST",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
            "x-real-ip": "203.0.113.102",
          },
          body: JSON.stringify({ ...validBody, turnstileToken: "" }),
        }),
      );
      expect(resTsFail.status).toBe(422);

      // Successful Turnstile creates pending friend application (201)
      verifyTurnstileToken.mockResolvedValueOnce(undefined);
      const resOk = await POST(
        new Request("https://blog.example.com/api/friends/apply", {
          method: "POST",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
            "x-real-ip": "203.0.113.103",
          },
          body: JSON.stringify(validBody),
        }),
      );
      expect(resOk.status).toBe(201);
      expect(await resOk.json()).toMatchObject({ status: "pending" });
      expect(verifyTurnstileToken).toHaveBeenLastCalledWith({
        secretKey: "ts-runtime-secret",
        token: "good-turnstile-token",
        remoteIp: "203.0.113.103",
      });

      // Duplicate application for same pending URL rejected with 409
      verifyTurnstileToken.mockResolvedValueOnce(undefined);
      const resDup = await POST(
        new Request("https://blog.example.com/api/friends/apply", {
          method: "POST",
          headers: {
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "content-type": "application/json",
            "x-real-ip": "203.0.113.104",
          },
          body: JSON.stringify(validBody),
        }),
      );
      expect(resDup.status).toBe(409);
    } finally {
      sqlite.close();
    }
  });
});
