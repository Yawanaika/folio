import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { siteSetting } from "@/server/db/schema";
import { createPostsService } from "@/server/modules/posts/service";
import {
  acknowledgeDbWrite,
  getDbCache,
  getGlobalSingleton,
  invalidateDbCache,
} from "./runtime-cache";

describe("DbRuntimeCache & global singleton infrastructure", () => {
  it("reuses global singletons by key and isolates separate DB instances", () => {
    const uniqueKey = `test.singleton.${Date.now()}.${Math.random()}`;
    const first = getGlobalSingleton(uniqueKey, () => ({ id: Math.random() }));
    const second = getGlobalSingleton(uniqueKey, () => ({ id: Math.random() }));
    expect(second).toBe(first);

    const s1 = openDatabase(":memory:");
    const s2 = openDatabase(":memory:");
    try {
      const db1 = createDb(s1);
      const db2 = createDb(s2);
      const c1 = getDbCache(db1);
      const c2 = getDbCache(db2);
      expect(c1).not.toBe(c2);

      let calls1 = 0;
      let calls2 = 0;
      expect(c1.getOrCompute(["settings"], "k", () => ++calls1)).toBe(1);
      expect(c1.getOrCompute(["settings"], "k", () => ++calls1)).toBe(1);
      expect(c2.getOrCompute(["settings"], "k", () => ++calls2)).toBe(1);
      expect(calls1).toBe(1);
      expect(calls2).toBe(1);
    } finally {
      s1.close();
      s2.close();
    }
  });

  it("supports domain-granular invalidation, acknowledgeWrite, and untracked write detection", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const cache = getDbCache(db);

      let postComputes = 0;
      let settingComputes = 0;

      expect(
        cache.getOrCompute(["posts"], "posts:list", () => `p-${++postComputes}`),
      ).toBe("p-1");
      expect(
        cache.getOrCompute(
          ["settings"],
          "settings:pub",
          () => `s-${++settingComputes}`,
        ),
      ).toBe("s-1");

      // Invalidating only 'posts' must preserve 'settings'
      invalidateDbCache(db, "posts");
      expect(
        cache.getOrCompute(["posts"], "posts:list", () => `p-${++postComputes}`),
      ).toBe("p-2");
      expect(
        cache.getOrCompute(
          ["settings"],
          "settings:pub",
          () => `s-${++settingComputes}`,
        ),
      ).toBe("s-1");

      // Acknowledged writes (e.g. audit_log / post_draft) keep cached domains warm
      db.insert(siteSetting)
        .values({ key: "private.ackTest", valueJson: "ok" })
        .run();
      acknowledgeDbWrite(db);
      expect(
        cache.getOrCompute(["posts"], "posts:list", () => `p-${++postComputes}`),
      ).toBe("p-2");
      expect(
        cache.getOrCompute(
          ["settings"],
          "settings:pub",
          () => `s-${++settingComputes}`,
        ),
      ).toBe("s-1");

      // Untracked direct SQLite writes auto-invalidate via SELECT total_changes()
      db.insert(siteSetting)
        .values({ key: "site.directWrite", valueJson: "hello" })
        .run();
      expect(
        cache.getOrCompute(["posts"], "posts:list", () => `p-${++postComputes}`),
      ).toBe("p-3");
      expect(
        cache.getOrCompute(
          ["settings"],
          "settings:pub",
          () => `s-${++settingComputes}`,
        ),
      ).toBe("s-2");
    } finally {
      sqlite.close();
    }
  });

  it("tracks nextScheduledAt and promotes due scheduled posts cleanly", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const cache = getDbCache(db);

      // With no scheduled posts, nextScheduledAt settles to null
      expect(posts.listPublic({ page: 1, size: 10 }).total).toBe(0);
      expect(cache.nextScheduledAt).toBeNull();

      // Create a future scheduled post
      const futureIso = new Date(Date.now() + 60_000).toISOString();
      posts.create({
        kind: "post",
        title: "未来定时文章",
        slug: "future-scheduled-post",
        summary: "",
        content: "即将发布",
        cover: "",
        tags: [],
        status: "scheduled",
        scheduledAt: futureIso,
        isPinned: false,
      });

      expect(posts.listPublic({ page: 1, size: 10 }).total).toBe(0);
      expect(typeof cache.nextScheduledAt).toBe("number");

      // Create an already-due scheduled post
      const pastIso = new Date(Date.now() - 5_000).toISOString();
      posts.create({
        kind: "post",
        title: "已到期定时文章",
        slug: "due-scheduled-post",
        summary: "",
        content: "立即自动发布",
        cover: "",
        tags: [],
        status: "scheduled",
        scheduledAt: pastIso,
        isPinned: false,
      });

      const pub = posts.listPublic({ page: 1, size: 10 });
      expect(pub.total).toBe(1);
      expect(pub.items[0]?.slug).toBe("due-scheduled-post");
    } finally {
      sqlite.close();
    }
  });

  it("isolates search queries from shared DbRuntimeCache and preserves warm cache after optOut writes", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const cache = getDbCache(db);
      const { createSearchService } = await import(
        "@/server/modules/search/service"
      );
      const { createCommentMailerStore } = await import(
        "@/server/modules/comments/mailer"
      );

      let hotComputes = 0;
      expect(
        cache.getOrCompute(["settings"], "hot:settings", () => ++hotComputes),
      ).toBe(1);

      // Flooding >600 distinct search queries must NOT evict hot shared cache entries
      const search = createSearchService(sqlite);
      for (let i = 0; i < 650; i++) {
        search.search({ q: `unique-query-${i}`, limit: 5 });
      }
      expect(
        cache.getOrCompute(["settings"], "hot:settings", () => ++hotComputes),
      ).toBe(1);

      // Non-cached optOut write acknowledges total_changes() without flushing hot domains
      createCommentMailerStore(db).optOut("reader@example.com");
      expect(
        cache.getOrCompute(["settings"], "hot:settings", () => ++hotComputes),
      ).toBe(1);
    } finally {
      sqlite.close();
    }
  });
});
