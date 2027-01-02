import { describe, expect, it } from "vitest";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { syncFriendFeedsSqlite } from "@/server/storage/friend-feed";
import { reconcileDatabase } from "./db-reconcile";

describe("Maintenance scripts (db-reconcile & sync-friend-feeds)", () => {
  it("syncFriendFeedsSqlite blocks private SSRF hosts, ingests RSS entries, and enforces 8-item cap", async () => {
    const db = openDatabase(":memory:");
    runMigrations(db);
    try {
      const now = Date.now();
      db.prepare(
        `
        INSERT INTO "friend_link" ("name", "url", "rss_url", "is_visible", "created_at", "updated_at")
        VALUES
          ('Public Blog', 'https://93.184.216.34', 'https://93.184.216.34/rss.xml', 1, ?, ?),
          ('Private SSRF', 'http://127.0.0.1', 'http://127.0.0.1:8080/feed.xml', 1, ?, ?),
          ('Hidden Blog', 'https://93.184.216.34', 'https://93.184.216.34/hidden.xml', 0, ?, ?)
        `,
      ).run(now, now, now, now, now, now);

      const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item><guid>g-1</guid><title>第一篇友链文章</title><link>https://93.184.216.34/p/1</link><description>摘要一</description><pubDate>Mon, 21 Dec 2026 10:00:00 GMT</pubDate></item>
        <item><guid>g-2</guid><title>第二篇友链文章</title><link>https://93.184.216.34/p/2</link><description>摘要二</description><pubDate>Tue, 22 Dec 2026 10:00:00 GMT</pubDate></item>
      </channel></rss>`;

      const mockFetch = (async () =>
        new Response(rssXml, {
          status: 200,
          headers: { "content-type": "application/rss+xml" },
        })) as unknown as typeof fetch;

      // Seed 7 historical items so after upserting 2 new items the 8-item cap kicks in
      for (let i = 1; i <= 7; i += 1) {
        db.prepare(
          `
          INSERT INTO "friend_feed_item" ("friend_id", "guid", "title", "url", "summary", "published_at", "fetched_at")
          VALUES (1, ?, ?, ?, '', ?, ?)
          `,
        ).run(
          `old-${i}`,
          `旧文章 ${i}`,
          `https://93.184.216.34/old/${i}`,
          now - i * 86_400_000 * 10,
          now,
        );
      }

      const summary = await syncFriendFeedsSqlite(db, { fetcher: mockFetch });
      expect(summary).toEqual({
        totalFeeds: 2,
        succeeded: 1,
        failed: 1,
        itemsUpserted: 2,
      });

      const items = db
        .prepare(
          'SELECT "guid", "title" FROM "friend_feed_item" WHERE "friend_id" = 1 ORDER BY "published_at" DESC',
        )
        .all() as Array<{ guid: string; title: string }>;
      expect(items).toHaveLength(8);
      expect(items.some((i) => i.guid === "g-1")).toBe(true);
      expect(items.some((i) => i.guid === "g-2")).toBe(true);

      const ssrfRow = db
        .prepare('SELECT "rss_last_error" AS err FROM "friend_link" WHERE "id" = 2')
        .get() as { err: string };
      expect(ssrfRow.err).toContain("内网");
    } finally {
      db.close();
    }
  });

  it("reconcileDatabase prunes stale 404 logs, expired pending newsletter subscribers, and orphaned friend feeds", () => {
    const db = openDatabase(":memory:");
    runMigrations(db);
    try {
      const now = 1_800_000_000_000;
      const dayMs = 24 * 60 * 60 * 1000;

      // 404 logs: one stale 1-hit scanner entry, one old high-hit entry (keep), one recent 1-hit entry (keep)
      db.prepare(
        `
        INSERT INTO "not_found_log" ("path", "hit_count", "last_referrer_host", "first_seen_at", "last_seen_at")
        VALUES
          ('/wp-login.php', 1, '', ?, ?),
          ('/old-popular', 12, '', ?, ?),
          ('/recent-miss', 1, '', ?, ?)
        `,
      ).run(
        now - 120 * dayMs,
        now - 100 * dayMs,
        now - 150 * dayMs,
        now - 120 * dayMs,
        now - 5 * dayMs,
        now - 5 * dayMs,
      );

      // Newsletter: one expired pending (>30d), one recent pending (keep), one old active (keep)
      db.prepare(
        `
        INSERT INTO "newsletter_subscriber" ("email", "status", "confirm_token_hash", "unsubscribe_token", "created_at", "updated_at")
        VALUES
          ('expired@example.com', 'pending', 'h1', 'u1', ?, ?),
          ('recent@example.com', 'pending', 'h2', 'u2', ?, ?),
          ('active@example.com', 'active', '', 'u3', ?, ?)
        `,
      ).run(
        now - 45 * dayMs,
        now - 45 * dayMs,
        now - 5 * dayMs,
        now - 5 * dayMs,
        now - 60 * dayMs,
        now - 60 * dayMs,
      );

      // Friend feed items: 10 items on active friend (trim to 8) + 2 items on hidden friend (prune all)
      db.prepare(
        `
        INSERT INTO "friend_link" ("name", "url", "rss_url", "is_visible", "created_at", "updated_at")
        VALUES
          ('Active', 'https://a.example.com', 'https://a.example.com/rss', 1, ?, ?),
          ('Hidden', 'https://b.example.com', '', 0, ?, ?)
        `,
      ).run(now, now, now, now);

      for (let i = 1; i <= 10; i += 1) {
        db.prepare(
          `
          INSERT INTO "friend_feed_item" ("friend_id", "guid", "title", "url", "summary", "published_at", "fetched_at")
          VALUES (1, ?, ?, ?, '', ?, ?)
          `,
        ).run(`a-${i}`, `A${i}`, `https://a.example.com/${i}`, now - i * 1000, now);
      }
      db.prepare(
        `
        INSERT INTO "friend_feed_item" ("friend_id", "guid", "title", "url", "summary", "published_at", "fetched_at")
        VALUES (2, 'b-1', 'B1', 'https://b.example.com/1', '', ?, ?)
        `,
      ).run(now, now);

      const summary = reconcileDatabase(db, { nowMs: now });
      expect(summary.notFoundPruned).toBe(1);
      expect(summary.pendingSubscribersPruned).toBe(1);
      expect(summary.friendFeedItemsPruned).toBe(3);

      const remaining404 = db
        .prepare('SELECT "path" FROM "not_found_log" ORDER BY "path"')
        .all() as Array<{ path: string }>;
      expect(remaining404.map((r) => r.path)).toEqual([
        "/old-popular",
        "/recent-miss",
      ]);

      const remainingSubs = db
        .prepare('SELECT "email" FROM "newsletter_subscriber" ORDER BY "email"')
        .all() as Array<{ email: string }>;
      expect(remainingSubs.map((r) => r.email)).toEqual([
        "active@example.com",
        "recent@example.com",
      ]);

      const remainingFeeds = db
        .prepare('SELECT "friend_id" FROM "friend_feed_item"')
        .all() as Array<{ friend_id: number }>;
      expect(remainingFeeds).toHaveLength(8);
      expect(remainingFeeds.every((r) => r.friend_id === 1)).toBe(true);
    } finally {
      db.close();
    }
  });

  it("rebuilds both [[wiki]] and Markdown /posts|/notes internal links during reconcile", () => {
    const db = openDatabase(":memory:");
    try {
      runMigrations(db);
      const now = Date.now();

      db.prepare(
        `INSERT INTO "post" ("id","kind","title","slug","content","status","created_at","updated_at")
         VALUES
           (1, 'post', 'Source', 'source-post', 'See [[wiki-target]], [post](/posts/md-post#sec), [note](https://blog.example.com/notes/md-note?x=1), and [ext](https://external.example.org/posts/external-target) but not \`/posts/ignored-code\`', 'published', ?, ?),
           (2, 'note', 'Wiki Target', 'wiki-target', 'body', 'published', ?, ?),
           (3, 'post', 'MD Post', 'md-post', 'body', 'published', ?, ?),
           (4, 'note', 'MD Note', 'md-note', 'body', 'published', ?, ?),
           (5, 'post', 'Ignored', 'ignored-code', 'body', 'published', ?, ?),
           (6, 'post', 'External Target', 'external-target', 'body', 'published', ?, ?)`,
      ).run(now, now, now, now, now, now, now, now, now, now, now, now);

      const summary = reconcileDatabase(db, {
        nowMs: now,
        siteUrl: "https://blog.example.com",
      });
      expect(summary.linksRebuilt).toBe(3);

      const rows = db
        .prepare(
          'SELECT "target_post_id" FROM "post_link" WHERE "source_post_id" = 1 ORDER BY "target_post_id"',
        )
        .all() as Array<{ target_post_id: number }>;
      expect(rows.map((r) => r.target_post_id)).toEqual([2, 3, 4]);
    } finally {
      db.close();
    }
  });
});
