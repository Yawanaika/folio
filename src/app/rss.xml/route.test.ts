import { afterEach, describe, expect, it, vi } from "vitest";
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

describe("GET /rss.xml visibility isolation", () => {
  it("excludes password-protected memos from ?kind=memo feed and public tags", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);

    try {
      const memos = createMemosService(db);
      memos.create({
        content: "公开碎碎念正文 #公开标签",
        images: [],
        tags: "公开标签",
        mood: "",
        isPinned: false,
        isPublic: true,
        visibility: "public",
      });
      memos.create({
        content: "绝密暗号碎碎念正文 #绝密标签",
        images: [],
        tags: "绝密标签",
        mood: "",
        isPinned: false,
        isPublic: true,
        visibility: "password",
        accessPassword: "open-sesame",
        accessHint: "测试提示",
      });
      memos.create({
        content: "未公开碎碎念正文 #私密标签",
        images: [],
        tags: "私密标签",
        mood: "",
        isPinned: false,
        isPublic: false,
        visibility: "public",
      });

      const publicList = memos.listPublic({ page: 1, size: 20 });
      expect(publicList.tags.map((t) => t.name)).toEqual(["公开标签"]);
      const secretTagFiltered = memos.listPublic({ tag: "绝密标签" });
      expect(secretTagFiltered.items).toHaveLength(0);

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

      const { GET } = await import("./route");
      const res = await GET(
        new Request("https://blog.example.com/rss.xml?kind=memo"),
      );
      expect(res.status).toBe(200);
      const xml = await res.text();
      expect(xml).toContain("公开碎碎念正文");
      expect(xml).not.toContain("绝密暗号碎碎念正文");
      expect(xml).not.toContain("绝密标签");
      expect(xml).not.toContain("未公开碎碎念正文");

      const etag = res.headers.get("etag");
      expect(etag).toBeTruthy();
      const cachedRes = await GET(
        new Request("https://blog.example.com/rss.xml?kind=memo", {
          headers: { "if-none-match": etag! },
        }),
      );
      expect(cachedRes.status).toBe(304);
    } finally {
      sqlite.close();
    }
  });

  it("excludes password-protected posts from default RSS feed", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);

    try {
      const posts = createPostsService(db);
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "公开长文",
          slug: "public-article",
          content: "这里是公开可见的长文正文。",
          summary: "公开摘要",
          status: "published",
          visibility: "public",
        }),
      );
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "暗号加密长文",
          slug: "locked-article",
          content: "绝密正文绝对不能出现在 RSS 中。",
          summary: "绝密摘要",
          status: "published",
          visibility: "password",
          accessPassword: "secret-pass",
        }),
      );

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

      const { GET } = await import("./route");
      const res = await GET(new Request("https://blog.example.com/rss.xml"));
      expect(res.status).toBe(200);
      const xml = await res.text();
      expect(xml).toContain("公开长文");
      expect(xml).not.toContain("暗号加密长文");
      expect(xml).not.toContain("绝密正文绝对不能出现在 RSS 中");
    } finally {
      sqlite.close();
    }
  });
});
