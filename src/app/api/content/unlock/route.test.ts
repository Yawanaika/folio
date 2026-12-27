import { afterEach, describe, expect, it, vi } from "vitest";
import { CONTENT_UNLOCK_COOKIE } from "@/server/auth/content-unlock";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createMemosService } from "@/server/modules/memos/service";
import { createPostInput } from "@/server/modules/posts/contracts";
import { createPostsService } from "@/server/modules/posts/service";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("POST /api/content/unlock", () => {
  it("grants unlock cookie on correct passphrase and rejects wrong passphrase / cross-origin / draft", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);

    try {
      const posts = createPostsService(db);
      const memos = createMemosService(db);

      const lockedPost = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "暗号长文",
          slug: "unlock-test-post",
          content: "受保护正文",
          status: "published",
          visibility: "password",
          accessPassword: "folio-secret",
        }),
      );
      const draftPost = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "草稿暗号长文",
          slug: "unlock-draft-post",
          content: "草稿正文",
          status: "draft",
          visibility: "password",
          accessPassword: "folio-secret",
        }),
      );
      const lockedMemo = memos.create({
        content: "暗号碎碎念",
        images: [],
        tags: "",
        mood: "",
        isPinned: false,
        isPublic: true,
        visibility: "password",
        accessPassword: "memo-secret",
      });

      vi.resetModules();
      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return {
          ...actual,
          getDb: () => db,
          getSqlite: () => sqlite,
        };
      });

      const { POST } = await import("./route");

      const crossRes = await POST(
        new Request("https://blog.example.com/api/content/unlock", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://evil.example.com",
            host: "blog.example.com",
            "x-real-ip": "198.51.100.1",
          },
          body: JSON.stringify({
            targetType: "post",
            targetId: lockedPost.id,
            password: "folio-secret",
          }),
        }),
      );
      expect(crossRes.status).toBe(403);

      const wrongRes = await POST(
        new Request("https://blog.example.com/api/content/unlock", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "x-real-ip": "198.51.100.2",
          },
          body: JSON.stringify({
            targetType: "post",
            targetId: lockedPost.id,
            password: "wrong-password",
          }),
        }),
      );
      expect(wrongRes.status).toBe(403);
      expect(wrongRes.headers.getSetCookie()).toHaveLength(0);

      const draftRes = await POST(
        new Request("https://blog.example.com/api/content/unlock", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "x-real-ip": "198.51.100.3",
          },
          body: JSON.stringify({
            targetType: "post",
            targetId: draftPost.id,
            password: "folio-secret",
          }),
        }),
      );
      expect(draftRes.status).toBe(404);

      const okPostRes = await POST(
        new Request("https://blog.example.com/api/content/unlock", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "x-real-ip": "198.51.100.4",
          },
          body: JSON.stringify({
            targetType: "post",
            targetId: lockedPost.id,
            password: "folio-secret",
          }),
        }),
      );
      expect(okPostRes.status).toBe(200);
      expect(await okPostRes.json()).toEqual({ unlocked: true });
      const postCookies = okPostRes.headers.getSetCookie();
      expect(
        postCookies.some(
          (c) =>
            c.startsWith(`${CONTENT_UNLOCK_COOKIE}=`) &&
            c.includes("HttpOnly"),
        ),
      ).toBe(true);

      const okMemoRes = await POST(
        new Request("https://blog.example.com/api/content/unlock", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://blog.example.com",
            host: "blog.example.com",
            "x-real-ip": "198.51.100.5",
          },
          body: JSON.stringify({
            targetType: "memo",
            targetId: lockedMemo.id,
            password: "memo-secret",
          }),
        }),
      );
      expect(okMemoRes.status).toBe(200);
      expect(
        okMemoRes.headers
          .getSetCookie()
          .some((c) => c.startsWith(`${CONTENT_UNLOCK_COOKIE}=`)),
      ).toBe(true);
    } finally {
      sqlite.close();
    }
  });
});
