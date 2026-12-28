import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { post } from "@/server/db/schema";
import { createPostInput } from "@/server/modules/posts/contracts";
import { getDigitalGardenHealth } from "@/server/modules/posts/garden-health";
import { createPostsService } from "@/server/modules/posts/service";

afterEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe("Epic 2C /llms.txt, raw Markdown API, and Digital Garden Health", () => {
  it("serves /llms.txt and /api/posts/[slug]?format=md while isolating locked content", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const posts = createPostsService(db);
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "公开架构文章",
          slug: "public-arch",
          summary: "一篇公开的架构设计摘要",
          content: "# 标题\n\n这里是公开 Markdown 正文。",
          status: "published",
          visibility: "public",
        }),
      );
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "加密机密文章",
          slug: "secret-arch",
          summary: "绝密摘要",
          content: "绝密内容",
          status: "published",
          visibility: "password",
          accessPassword: "secret-pass",
        }),
      );

      vi.resetModules();
      vi.doMock("next/headers", () => ({
        cookies: async () => ({ get: () => undefined }),
        headers: async () => new Headers(),
      }));
      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return { ...actual, getDb: () => db, getSqlite: () => sqlite };
      });

      const llmsMod = await import("@/app/llms.txt/route");
      const llmsRes = await llmsMod.GET(
        new Request("https://blog.example.com/llms.txt"),
      );
      expect(llmsRes.status).toBe(200);
      const llmsBody = await llmsRes.text();
      expect(llmsBody).toContain("公开架构文章");
      expect(llmsBody).toContain("/api/posts/public-arch?format=md");
      expect(llmsBody).not.toContain("加密机密文章");
      expect(llmsBody).not.toContain("secret-arch");

      const postApiMod = await import("@/app/api/posts/[slug]/route");
      const mdRes = await postApiMod.GET(
        new Request("https://blog.example.com/api/posts/public-arch?format=md"),
        { params: Promise.resolve({ slug: "public-arch" }) },
      );
      expect(mdRes.status).toBe(200);
      expect(mdRes.headers.get("content-type")).toContain("text/markdown");
      const mdText = await mdRes.text();
      expect(mdText).toContain("title: 公开架构文章");
      expect(mdText).toContain("这里是公开 Markdown 正文");

      const lockedMdRes = await postApiMod.GET(
        new Request("https://blog.example.com/api/posts/secret-arch?format=md"),
        { params: Promise.resolve({ slug: "secret-arch" }) },
      );
      expect(lockedMdRes.status).toBe(403);
      expect(await lockedMdRes.text()).not.toContain("绝密内容");
    } finally {
      sqlite.close();
    }
  });

  it("detects dangling wikilinks, orphan notes, and stale seedlings", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const posts = createPostsService(db);
      const n1 = posts.create(
        createPostInput.parse({
          kind: "note",
          maturity: "seedling",
          title: "孤儿萌芽笔记",
          slug: "orphan-seed",
          content: "指向 [[missing-target]] 和 [[linked-target]]。",
          status: "published",
        }),
      );
      posts.create(
        createPostInput.parse({
          kind: "note",
          maturity: "evergreen",
          title: "被引用常青笔记",
          slug: "linked-target",
          content: "常青正文。",
          status: "published",
        }),
      );
      // Re-save n1 so link to linked-target gets recorded in post_link
      posts.update(n1.id, {
        content: "指向 [[missing-target]] 和 [[linked-target]]。",
      });

      // Backdate n1 updatedAt by 45 days
      const fortyFiveDaysAgo = new Date(Date.now() - 45 * 86_400_000);
      db.update(post)
        .set({ updatedAt: fortyFiveDaysAgo })
        .where(eq(post.id, n1.id))
        .run();

      const report = getDigitalGardenHealth(db, { staleDays: 30 });
      expect(report.summary.danglingLinkCount).toBe(1);
      expect(report.danglingLinks[0]?.slug).toBe("missing-target");
      expect(report.summary.orphanNoteCount).toBe(1);
      expect(report.orphanNotes[0]?.slug).toBe("orphan-seed");
      expect(report.summary.staleSeedlingCount).toBe(1);
      expect(report.staleSeedlings[0]?.daysStale).toBeGreaterThanOrEqual(44);
    } finally {
      sqlite.close();
    }
  });
});
