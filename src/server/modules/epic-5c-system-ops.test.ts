import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import {
  album,
  category,
  friendLink,
  newsletterSubscriber,
  siteSetting,
  user,
} from "@/server/db/schema";
import { createAlbumsService } from "@/server/modules/albums/service";
import {
  exportReadableSiteArchive,
  getSystemHealthOverview,
  runOnlineReconcile,
} from "@/server/modules/backup/system-ops";
import { createBookmarksService } from "@/server/modules/bookmarks/service";
import { createBooksService } from "@/server/modules/books/service";
import { createFriendsService } from "@/server/modules/friends/service";
import { createMemosService } from "@/server/modules/memos/service";
import { createPostInput } from "@/server/modules/posts/contracts";
import { createPostsService } from "@/server/modules/posts/service";
import { createTaxonomyService } from "@/server/modules/taxonomy/service";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
  headers: vi.fn(async () => new Headers()),
}));

describe("Epic 5C system health, online reconcile, and sanitized readable archive", () => {
  it("reports SQLite/backup/sync health and reconciles drifted counts & post links online", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), "folio-ops-bak-"));

    try {
      fs.writeFileSync(
        path.join(backupDir, "folio-2026-12-01T00-00-00-000Z.db.gz"),
        Buffer.from("backup-bytes"),
      );

      const taxonomy = createTaxonomyService(db);
      const cat = taxonomy.createCategory({
        name: "运维",
        slug: "ops",
        description: "",
        sortOrder: 0,
      });

      const posts = createPostsService(db);
      posts.create(
        createPostInput.parse({
          kind: "note",
          title: "目标笔记",
          slug: "target-note",
          content: "hello",
          status: "published",
          categoryId: cat.id,
        }),
      );
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "源文章",
          slug: "source-post",
          content: "参考 [[target-note]]",
          status: "published",
          categoryId: cat.id,
        }),
      );

      const albums = createAlbumsService(db);
      const alb = albums.createAlbum({
        title: "摄影",
        slug: "photo-set",
        description: "",
        cover: "",
        sortOrder: 0,
        isPublic: true,
        visibility: "public",
        accessHint: "",
      });
      albums.addPhoto({
        albumId: alb.id,
        title: "P1",
        caption: "",
        url: "https://img.example.com/1.jpg",
        remotePath: "",
        width: 100,
        height: 100,
        sizeBytes: 123,
        mime: "image/jpeg",
        location: "Tokyo",
        camera: "Sony A7",
        takenAt: "2026-01-01",
        sortOrder: 0,
      });

      // Intentionally corrupt cached counts & delete post_link edges
      db.update(category)
        .set({ postCount: 99 })
        .where(eq(category.id, cat.id))
        .run();
      db.update(album)
        .set({ photoCount: 99 })
        .where(eq(album.id, alb.id))
        .run();
      sqlite.prepare('DELETE FROM "post_link"').run();

      // Add a friend with RSS error and a pending application
      const friends = createFriendsService(db);
      const okFriend = friends.create({
        name: "异常友邻",
        url: "https://broken-rss.example.com",
        avatar: "",
        description: "",
        category: "友邻",
        rssUrl: "https://broken-rss.example.com/rss.xml",
        sortOrder: 0,
        isVisible: true,
      });
      db.update(friendLink)
        .set({ rssLastError: "HTTP 502" })
        .where(eq(friendLink.id, okFriend.id))
        .run();
      friends.submitApplication({
        name: "新申请友邻",
        url: "https://new-applicant.example.com",
        avatar: "",
        description: "hi",
        rssUrl: "",
        applicantEmail: "applicant-private@example.com",
        honeypot: "",
      });

      const healthBefore = getSystemHealthOverview(db, { backupDir });
      expect(healthBefore.database.latestMigration).toContain("0016");
      expect(healthBefore.backups.localBackupCount).toBe(1);
      expect(healthBefore.syncs.friends.rssErrorCount).toBe(1);
      expect(healthBefore.syncs.friends.pendingApplications).toBe(1);
      expect(healthBefore.healthy).toBe(false);
      expect(healthBefore.anomalies.some((a) => a.includes("RSS"))).toBe(true);

      const rec = runOnlineReconcile(db);
      expect(rec.summary.categoriesFixed).toBe(1);
      expect(rec.summary.albumsFixed).toBe(1);
      expect(rec.summary.linksRebuilt).toBe(1);

      expect(taxonomy.listCategories()[0]?.postCount).toBe(2);
      expect(albums.getAdminAlbumById(alb.id).album.photoCount).toBe(1);

      const healthAfter = getSystemHealthOverview(db, { backupDir });
      expect(healthAfter.lastReconcile?.summary.linksRebuilt).toBe(1);
    } finally {
      sqlite.close();
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
  });

  it("exports human-readable JSON and Markdown .tar.gz archives with zero secret or PII leakage", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const now = new Date();
      // Seed sensitive data that MUST NEVER appear in exported archives
      db.insert(user)
        .values({
          username: "admin",
          passwordHash: "scrypt:ADMIN_SUPER_HASH_DO_NOT_LEAK",
          displayName: "Admin",
          createdAt: now,
          updatedAt: now,
        })
        .run();
      db.insert(siteSetting)
        .values({
          key: "private.backup.r2",
          valueJson: {
            secretKeyEnc: "SECRET_R2_CREDENTIAL_999",
            accessKeyEnc: "SECRET_R2_ACCESS_888",
          },
          updatedAt: now,
        })
        .run();
      db.insert(siteSetting)
        .values({
          key: "site.profile",
          valueJson: {
            siteName: "纸感书房",
            apiToken: "SHOULD_BE_STRIPPED_TOKEN",
          },
          updatedAt: now,
        })
        .run();
      db.insert(newsletterSubscriber)
        .values({
          email: "private-subscriber@example.com",
          status: "active",
          confirmTokenHash: "CONFIRM_SECRET_TOKEN",
          unsubscribeToken: "UNSUB_SECRET_TOKEN",
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const posts = createPostsService(db);
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "私密暗号长文",
          slug: "locked-essay",
          content: "正文内容",
          status: "published",
          visibility: "password",
          accessPassword: "my-post-secret-pass",
          accessHint: "暗号提示",
        }),
      );
      createMemosService(db).create({
        content: "一条碎碎念",
        images: [],
        tags: "日常",
        mood: "晴",
        isPinned: false,
        isPublic: true,
        visibility: "password",
        accessPassword: "my-memo-secret-pass",
        accessHint: "动态提示",
      });
      createBooksService(db).create({
        title: "设计数据密集型应用",
        author: "Martin Kleppmann",
        isbn: "9781449373320",
        cover: "",
        status: "read",
        rating: 5,
        progress: "100%",
        category: "计算机",
        review: "经典之作",
        quote: "",
        noteSlug: "",
        externalUrl: "",
        startedAt: "",
        finishedAt: "",
        isPinned: false,
        isVisible: true,
        sortOrder: 0,
      });
      createBookmarksService(db).create({
        title: "MDN",
        url: "https://developer.mozilla.org",
        description: "Web docs",
        category: "参考",
        icon: "",
        tags: "",
        isFeatured: false,
        sortOrder: 0,
        isVisible: true,
      });
      createFriendsService(db).submitApplication({
        name: "友邻申请者",
        url: "https://friend-pii.example.com",
        avatar: "",
        description: "hello",
        rssUrl: "",
        applicantEmail: "friend-secret-email@example.com",
        honeypot: "",
      });

      const forbiddenTokens = [
        "ADMIN_SUPER_HASH_DO_NOT_LEAK",
        "SECRET_R2_CREDENTIAL_999",
        "SECRET_R2_ACCESS_888",
        "SHOULD_BE_STRIPPED_TOKEN",
        "private-subscriber@example.com",
        "CONFIRM_SECRET_TOKEN",
        "UNSUB_SECRET_TOKEN",
        "my-post-secret-pass",
        "my-memo-secret-pass",
        "friend-secret-email@example.com",
        "accessPasswordHash",
        "private.backup.r2",
      ];

      // 1. JSON archive
      const jsonArchive = exportReadableSiteArchive(db, "json");
      const jsonText = jsonArchive.buffer.toString("utf8");
      const parsed = JSON.parse(jsonText) as {
        counts: { posts: number; memos: number; books: number; bookmarks: number };
        settings: Record<string, Record<string, unknown>>;
      };
      expect(parsed.counts.posts).toBe(1);
      expect(parsed.counts.memos).toBe(1);
      expect(parsed.counts.books).toBe(1);
      expect(parsed.counts.bookmarks).toBe(1);
      expect(parsed.settings["site.profile"]?.siteName).toBe("纸感书房");
      expect(parsed.settings["site.profile"]?.apiToken).toBeUndefined();

      for (const secret of forbiddenTokens) {
        expect(jsonText).not.toContain(secret);
      }

      // 2. Markdown .tar.gz archive
      const mdArchive = exportReadableSiteArchive(db, "markdown");
      const rawTar = zlib.gunzipSync(mdArchive.buffer).toString("utf8");
      expect(rawTar).toContain("folio-archive/README.md");
      expect(rawTar).toContain("folio-archive/posts/locked-essay.md");
      expect(rawTar).toContain("folio-archive/memos.md");
      expect(rawTar).toContain("folio-archive/books.md");
      expect(rawTar).toContain("folio-archive/bookmarks.md");
      expect(rawTar).toContain("folio-archive/friends.md");
      expect(rawTar).toContain("folio-archive/settings.json");
      expect(rawTar).toContain("设计数据密集型应用");

      for (const secret of forbiddenTokens) {
        expect(rawTar).not.toContain(secret);
      }
    } finally {
      sqlite.close();
    }
  });

  it("enforces requireAdminSession on /api/admin/system/* endpoints", async () => {
    const { GET: getHealth } = await import(
      "@/app/api/admin/system/health/route"
    );
    const { POST: postReconcile } = await import(
      "@/app/api/admin/system/reconcile/route"
    );
    const { GET: getExport } = await import(
      "@/app/api/admin/system/export/route"
    );

    const resHealth = await getHealth(
      new Request("http://localhost:3000/api/admin/system/health"),
    );
    expect(resHealth.status).toBe(401);

    const resReconcile = await postReconcile(
      new Request("http://localhost:3000/api/admin/system/reconcile", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      }),
    );
    expect(resReconcile.status).toBe(401);

    const resExport = await getExport(
      new Request("http://localhost:3000/api/admin/system/export?format=json"),
    );
    expect(resExport.status).toBe(401);
  });
});
