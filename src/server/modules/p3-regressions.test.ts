import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  generateTotpCode,
  generateTotpSecret,
  verifyAndConsumeTotpCode,
} from "@/server/auth/totp";
import { getDbCache } from "@/server/cache/runtime-cache";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { friendFeedItem, post, postLink } from "@/server/db/schema";
import { createAnimeService } from "@/server/modules/anime";
import { createFriendsService } from "@/server/modules/friends";
import { createPostsService, getPublicKnowledgeGraph } from "@/server/modules/posts";

describe("P3 regressions (#27, #28)", () => {
  it("#27.3: prevents TOTP replay within the acceptance window while allowing the next time step", () => {
    const secret = generateTotpSecret();
    const scope = {};
    const t0 = 1_700_000_000_000;
    const code0 = generateTotpCode(secret, t0);

    // First verification succeeds
    expect(
      verifyAndConsumeTotpCode({
        userId: 1,
        secretBase32: secret,
        rawCode: code0,
        timestampMs: t0,
        scopeKey: scope,
      }),
    ).toBe(true);

    // Exact replay at the same step or within +30s window is rejected
    expect(
      verifyAndConsumeTotpCode({
        userId: 1,
        secretBase32: secret,
        rawCode: code0,
        timestampMs: t0 + 5_000,
        scopeKey: scope,
      }),
    ).toBe(false);
    expect(
      verifyAndConsumeTotpCode({
        userId: 1,
        secretBase32: secret,
        rawCode: code0,
        timestampMs: t0 + 30_000,
        scopeKey: scope,
      }),
    ).toBe(false);

    // Next distinct 30s time step succeeds
    const tNext = t0 + 30_000;
    const codeNext = generateTotpCode(secret, tNext);
    expect(
      verifyAndConsumeTotpCode({
        userId: 1,
        secretBase32: secret,
        rawCode: codeNext,
        timestampMs: tNext,
        scopeKey: scope,
      }),
    ).toBe(true);
  });

  it("#28.2: SQL-filtered feed query finds matching tagged posts without 500-row truncation", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);

      posts.create({
        kind: "post",
        maturity: null,
        title: "Old Rare Post",
        slug: "old-rare-post",
        summary: "Rare",
        content: "Body",
        cover: "",
        tags: ["RareTag"],
        status: "published",
        visibility: "public",
        publishedAt: "2020-01-01T00:00:00.000Z",
        isPinned: false,
      });

      posts.create({
        kind: "post",
        maturity: null,
        title: "New Ordinary Post",
        slug: "new-ordinary-post",
        summary: "Normal",
        content: "Body",
        cover: "",
        tags: ["Common"],
        status: "published",
        visibility: "public",
        publishedAt: "2026-01-01T00:00:00.000Z",
        isPinned: false,
      });

      const filtered = posts.listAllPublishedForFeeds({
        limit: 1,
        tag: "raretag",
      });
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.slug).toBe("old-rare-post");
    } finally {
      sqlite.close();
    }
  });

  it("#28.3: clearing rssUrl on a friend immediately removes stale friend_feed_item rows", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const friends = createFriendsService(db);
      const now = new Date();

      const created = friends.create({
        name: "Friend Blog",
        url: "https://friend.example.com",
        avatar: "",
        description: "",
        category: "友邻",
        rssUrl: "https://friend.example.com/rss.xml",
        sortOrder: 0,
        isVisible: true,
      });

      db.insert(friendFeedItem)
        .values({
          friendId: created.id,
          guid: "item-1",
          title: "Old RSS Post",
          url: "https://friend.example.com/1",
          summary: "",
          publishedAt: now,
          fetchedAt: now,
        })
        .run();

      expect(
        db
          .select()
          .from(friendFeedItem)
          .where(eq(friendFeedItem.friendId, created.id))
          .all(),
      ).toHaveLength(1);

      friends.update(created.id, { rssUrl: "" });

      expect(
        db
          .select()
          .from(friendFeedItem)
          .where(eq(friendFeedItem.friendId, created.id))
          .all(),
      ).toHaveLength(0);
    } finally {
      sqlite.close();
    }
  });

  it("#28.5: local knowledge graph resolves older center nodes beyond the 240-post global cap", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const baseMs = Date.parse("2020-01-01T00:00:00.000Z");

      // Insert 245 posts directly; post #1 and #2 are older than the latest 240
      const values = Array.from({ length: 245 }, (_, idx) => {
        const n = idx + 1;
        const ts = new Date(baseMs + n * 60_000);
        return {
          kind: "post" as const,
          title: `Post ${n}`,
          slug: `post-${n}`,
          content: `Body ${n}`,
          status: "published" as const,
          visibility: "public" as const,
          publishedAt: ts,
          createdAt: ts,
          updatedAt: ts,
        };
      });
      db.insert(post).values(values).run();

      const p1 = db
        .select({ id: post.id })
        .from(post)
        .where(eq(post.slug, "post-1"))
        .get()!;
      const p2 = db
        .select({ id: post.id })
        .from(post)
        .where(eq(post.slug, "post-2"))
        .get()!;
      db.insert(postLink)
        .values({ sourcePostId: p1.id, targetPostId: p2.id })
        .run();

      const local = getPublicKnowledgeGraph(db, "post-1");
      expect(local.centerId).toBe(p1.id);
      expect(local.nodes.map((n) => n.slug).sort()).toEqual(["post-1", "post-2"]);
      expect(local.edges).toHaveLength(1);
    } finally {
      sqlite.close();
    }
  });

  it("#28.6: anime persistSyncError invalidates the anime cache domain", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const cache = getDbCache(db);

      const anime = createAnimeService(db, {
        fetchImpl: (async () => {
          throw new Error("Simulated Bangumi outage");
        }) as unknown as typeof fetch,
      });

      anime.saveConfig({
        enabled: true,
        username: "testuser",
      });

      const verBefore = cache.getVersionTag(["anime"]);
      await expect(anime.syncNow()).rejects.toThrow();
      expect(cache.getVersionTag(["anime"])).not.toBe(verBefore);
    } finally {
      sqlite.close();
    }
  });
});
