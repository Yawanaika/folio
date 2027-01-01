import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { imagebedSetting, media } from "@/server/db/schema";
import { createPostInput } from "@/server/modules/posts/contracts";
import { createPostsService } from "@/server/modules/posts/service";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("/api/posts/preview/[slug] route", () => {
  it("serves public post previews with cache headers, redacts blurred media, and returns 404 for draft/password/auth/invalid slugs", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    const posts = createPostsService(db);

    try {
      const now = new Date();
      db.insert(imagebedSetting)
        .values({
          id: 1,
          enabled: true,
          baseUrl: "https://img.example.com",
          publicBaseUrl: "/m",
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: imagebedSetting.id,
          set: {
            enabled: true,
            baseUrl: "https://img.example.com",
            publicBaseUrl: "/m",
            updatedAt: now,
          },
        })
        .run();
      db.insert(media)
        .values({
          url: "https://img.example.com/file/secret-photo.jpg",
          remotePath: "secret-photo.jpg",
          storage: "imagebed",
          mime: "image/jpeg",
          sizeBytes: 1024,
          isBlurred: true,
          createdAt: now,
        })
        .run();

      await posts.create(
        createPostInput.parse({
          kind: "post",
          title: "公开预览测试",
          slug: "public-preview",
          summary:
            "裸链隐私图 https://img.example.com/file/secret-photo.jpg 与正常说明。",
          content: "正文详情内容。",
          status: "published",
          visibility: "public",
        }),
      );

      await posts.create(
        createPostInput.parse({
          kind: "post",
          title: "草稿文章",
          slug: "draft-preview",
          content: "草稿秘密内容",
          status: "draft",
          visibility: "public",
        }),
      );

      await posts.create(
        createPostInput.parse({
          kind: "post",
          title: "暗号锁文章",
          slug: "locked-preview",
          content: "暗号锁秘密内容",
          status: "published",
          visibility: "password",
          accessPassword: "secret-passphrase-123",
        }),
      );

      await posts.create(
        createPostInput.parse({
          kind: "post",
          title: "登录可见文章",
          slug: "auth-preview",
          content: "仅登录用户可见",
          status: "published",
          visibility: "auth",
        }),
      );

      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return { ...actual, getDb: () => db, getSqlite: () => sqlite };
      });

      const { GET } = await import("./route");

      // Public published post returns 200 with Cache-Control and redacted blurred media URL
      const resPublic = await GET(
        new Request("https://blog.example.com/api/posts/preview/public-preview"),
        { params: Promise.resolve({ slug: "public-preview" }) },
      );
      expect(resPublic.status).toBe(200);
      expect(resPublic.headers.get("cache-control")).toBe(
        "public, max-age=60, stale-while-revalidate=300",
      );
      const body = (await resPublic.json()) as {
        slug: string;
        title: string;
        href: string;
        excerpt: string;
        locked: boolean;
      };
      expect(body.slug).toBe("public-preview");
      expect(body.title).toBe("公开预览测试");
      expect(body.href).toBe("/posts/public-preview");
      expect(body.locked).toBe(false);
      expect(body.excerpt).toContain("正常说明");
      expect(body.excerpt).not.toContain("secret-photo.jpg");
      expect(body.excerpt).not.toContain("img.example.com");

      // Password-locked and auth-only published posts return locked metadata with empty excerpt & zero counts
      for (const slug of ["locked-preview", "auth-preview"]) {
        const resLocked = await GET(
          new Request(`https://blog.example.com/api/posts/preview/${slug}`),
          { params: Promise.resolve({ slug }) },
        );
        expect(resLocked.status).toBe(200);
        const lockedBody = (await resLocked.json()) as {
          locked: boolean;
          excerpt: string;
          wordCount: number;
          readingTime: number;
        };
        expect(lockedBody.locked).toBe(true);
        expect(lockedBody.excerpt).toBe("");
        expect(lockedBody.wordCount).toBe(0);
        expect(lockedBody.readingTime).toBe(0);
      }

      // Draft, missing, and invalid slugs all return 404
      for (const slug of ["draft-preview", "non-existent", "../bad slug!"]) {
        const res = await GET(
          new Request(
            `https://blog.example.com/api/posts/preview/${encodeURIComponent(slug)}`,
          ),
          { params: Promise.resolve({ slug }) },
        );
        expect(res.status).toBe(404);
      }
    } finally {
      sqlite.close();
    }
  });
});
