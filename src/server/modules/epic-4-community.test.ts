import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { newsletterSubscriber } from "@/server/db/schema";
import { createFriendsService } from "@/server/modules/friends/service";
import { createNewsletterService } from "@/server/modules/newsletter/service";
import { createPostInput } from "@/server/modules/posts/contracts";
import { createPostsService } from "@/server/modules/posts/service";

describe("Epic 4 Newsletter journal tools, Friend application queue, and OPML", () => {
  it("generates monthly digest, previews custom markdown issue, and exports formula-safe CSV", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const posts = createPostsService(db);
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "十二月架构笔记",
          slug: "dec-arch-note",
          summary: "一篇公开的架构总结",
          content: "正文内容",
          status: "published",
          visibility: "public",
        }),
      );

      db.insert(newsletterSubscriber)
        .values([
          {
            email: "reader@example.com",
            status: "active",
            confirmTokenHash: "",
            unsubscribeToken: "tok-1",
            confirmedAt: new Date(),
          },
          {
            email: "=cmd@example.com",
            status: "pending",
            confirmTokenHash: "h",
            unsubscribeToken: "tok-2",
          },
        ])
        .run();

      const nl = createNewsletterService(db);
      const digest = nl.generateMonthlyDigest(30);
      expect(digest.counts.posts).toBe(1);
      expect(digest.markdown).toContain("十二月架构笔记");

      const preview = await nl.previewIssue({
        mode: "custom",
        customSubject: "12 月月报",
        markdownBody: "## 本月回顾\n\n- 完成 **Newsletter** 升级",
      });
      expect(preview.subject).toBe("12 月月报");
      expect(preview.html).toContain("<strong>Newsletter</strong>");

      const csv = nl.exportSubscribersCsv();
      expect(csv.count).toBe(2);
      expect(csv.csv).toContain("reader@example.com");
      // Neutralize leading "=" against CSV formula injection
      expect(csv.csv).toContain(`"'=cmd@example.com"`);
    } finally {
      sqlite.close();
    }
  });

  it("handles friend self-application review queue and OPML export/import roundtrip", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const friends = createFriendsService(db);

      // Submit visitor application -> starts pending & invisible publicly
      const applied = friends.submitApplication({
        name: "青灯书屋",
        url: "https://qingdeng.example.org",
        description: "写技术与读书札记",
        rssUrl: "https://qingdeng.example.org/rss.xml",
        applicantEmail: "owner@qingdeng.example.org",
      });
      expect(applied.status).toBe("pending");
      expect(applied.isVisible).toBe(false);
      expect(friends.listPublic()).toHaveLength(0);

      // Duplicate application rejected while pending
      expect(() =>
        friends.submitApplication({
          name: "青灯书屋",
          url: "https://qingdeng.example.org/",
          description: "重复提交",
        }),
      ).toThrow();

      // Localhost / SSRF URLs rejected
      expect(() =>
        friends.submitApplication({
          name: "本地测试",
          url: "http://127.0.0.1:8080",
          description: "非法内网地址",
        }),
      ).toThrow();

      // Admin approves -> appears in public list & OPML export
      friends.update(applied.id, { status: "approved", isVisible: true });
      expect(friends.listPublic()).toHaveLength(1);

      const opmlXml = friends.exportOpml("Folio", "https://blog.example.com");
      expect(opmlXml).toContain('<opml version="2.0">');
      expect(opmlXml).toContain('xmlUrl="https://qingdeng.example.org/rss.xml"');

      // Import OPML containing 1 duplicate + 1 new valid + 1 invalid localhost
      const imported = friends.importOpml({
        xml: `<?xml version="1.0"?>
<opml version="2.0">
  <body>
    <outline title="青灯书屋" htmlUrl="https://qingdeng.example.org" xmlUrl="https://qingdeng.example.org/rss.xml" />
    <outline title="远山博客" htmlUrl="https://yuanshan.example.net" xmlUrl="https://yuanshan.example.net/feed.xml" description="独立写作" />
    <outline title="内网坏源" htmlUrl="http://localhost/feed" xmlUrl="http://localhost/rss.xml" />
  </body>
</opml>`,
      });
      expect(imported.imported).toBe(1);
      expect(imported.skipped).toBe(1);
      expect(imported.failed).toBe(1);
      expect(friends.listPublic()).toHaveLength(2);
    } finally {
      sqlite.close();
    }
  });
});
