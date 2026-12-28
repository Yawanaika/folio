import { describe, expect, it } from "vitest";
import {
  buildContentUnlockCookieHeader,
  hasContentAccess,
  hashContentPasswordSync,
  makeUnlockGrantKey,
  parseUnlockCookie,
  verifyContentPasswordSync,
} from "@/server/auth/content-unlock";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { renderMarkdownWithToc } from "@/server/markdown";
import { createBooksService } from "@/server/modules/books";
import { createCommentMailerStore } from "@/server/modules/comments/mailer";
import { createFriendsService } from "@/server/modules/friends";
import { parseFriendFeed } from "@/server/modules/friends/feed-parser";
import { createMemosService } from "@/server/modules/memos";
import { createNewsletterService } from "@/server/modules/newsletter";
import {
  createPostsService,
  getPublicKnowledgeGraph,
  getPublicPostPreview,
} from "@/server/modules/posts";
import { createReactionsService } from "@/server/modules/reactions";
import {
  createRedirectsService,
  createRedirectInput,
} from "@/server/modules/redirects";
import { createSearchService } from "@/server/modules/search";
import { createSeriesService } from "@/server/modules/series";
import { createSettingsService } from "@/server/modules/settings";

describe("Garden, reading, community, redirects, and analytics extensions", () => {
  it("renders Tufte sidenotes from GFM footnotes while sanitizing XSS", async () => {
    const md = [
      "这是一段带边注的正文[^1]。",
      "",
      "[^1]: 边注内容支持 **加粗** 与安全过滤 <script>alert(1)</script>。",
    ].join("\n");

    const { html } = await renderMarkdownWithToc(md);
    expect(html).toContain('class="prose-sidenote-wrap"');
    expect(html).toContain('class="prose-sidenote"');
    expect(html).toContain("<strong>加粗</strong>");
    expect(html).toContain("prose-footnotes-fallback");
    expect(html).not.toContain("<script>");
  });

  it("serves wiki-link hover previews, knowledge graph, series navigation, and enforces content lock with zero leaks", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const series = createSeriesService(db);
      const memos = createMemosService(db);
      const search = createSearchService(sqlite);

      const ser = series.create({
        title: "SQLite 单体架构手记",
        slug: "sqlite-monolith",
        description: "深入单进程站点设计",
        cover: "",
        sortOrder: 0,
        isVisible: true,
      });

      const p1 = posts.create({
        kind: "note",
        maturity: "evergreen",
        title: "第一章：WAL 模式",
        slug: "wal-mode",
        summary: "WAL 写入并发原理解析",
        content: "延伸阅读 [[fts5-search|第二章]]。",
        cover: "",
        seriesId: ser.id,
        seriesOrder: 1,
        tags: ["SQLite"],
        status: "published",
        visibility: "public",
        accessPassword: "",
        accessHint: "",
        isPinned: false,
      });

      const p2 = posts.create({
        kind: "post",
        maturity: null,
        title: "第二章：FTS5 中文检索",
        slug: "fts5-search",
        summary: "使用 trigram 实现免分词中文搜索",
        content: "回顾 [[wal-mode]] 的持久化设计。",
        cover: "",
        seriesId: ser.id,
        seriesOrder: 2,
        tags: ["SQLite"],
        status: "published",
        visibility: "public",
        accessPassword: "",
        accessHint: "",
        isPinned: false,
      });

      const lockedPost = posts.create({
        kind: "post",
        maturity: null,
        title: "年度私密复盘",
        slug: "annual-secret-review",
        summary: "绝密内容摘要不能泄露",
        content: "TOP_SECRET_PHRASE_XYZ 仅暗号可见正文。",
        cover: "",
        seriesId: ser.id,
        seriesOrder: 3,
        tags: [],
        status: "published",
        visibility: "password",
        accessPassword: "open-sesame",
        accessHint: "芝麻开门英文",
        isPinned: false,
      });

      // 1. Wiki-link preview redacts locked post excerpt
      const pubPreview = getPublicPostPreview(db, "wal-mode");
      expect(pubPreview?.title).toBe("第一章：WAL 模式");
      expect(pubPreview?.locked).toBe(false);
      expect(pubPreview?.excerpt).toContain("WAL");

      const lockedPreview = getPublicPostPreview(db, "annual-secret-review");
      expect(lockedPreview?.locked).toBe(true);
      expect(lockedPreview?.excerpt).toBe("");

      // 2. Knowledge graph builds global & local graphs
      const localGraph = getPublicKnowledgeGraph(db, "wal-mode");
      expect(localGraph.centerId).toBe(p1.id);
      expect(localGraph.nodes.map((n) => n.slug)).toContain("fts5-search");
      expect(localGraph.edges.length).toBeGreaterThanOrEqual(1);

      // 3. Series context provides chapter order & prev/next
      const ctx = series.getPostSeriesContext(ser.id, p2.id);
      expect(ctx?.index).toBe(1);
      expect(ctx?.total).toBe(3);
      expect(ctx?.prev?.slug).toBe("wal-mode");
      expect(ctx?.next?.slug).toBe("annual-secret-review");
      expect(ctx?.next?.locked).toBe(true);
      expect(ctx?.next?.summary).toBe("");

      // 4. Feeds, Sitemap, and Search exclude locked post completely
      expect(
        posts.listAllPublishedForFeeds(50).some((item) => item.id === lockedPost.id),
      ).toBe(false);
      expect(
        posts.listAllPublishedForSitemap().some((item) => item.slug === "annual-secret-review"),
      ).toBe(false);
      expect(search.search({ q: "TOP_SECRET_PHRASE_XYZ", limit: 10 }).total).toBe(0);

      // 5. Passphrase hashing & signed unlock cookie + invalidation on password change
      const hash = hashContentPasswordSync("open-sesame");
      expect(verifyContentPasswordSync("open-sesame", hash)).toBe(true);
      expect(verifyContentPasswordSync("wrong", hash)).toBe(false);

      const meta = posts.getAccessMetaById(lockedPost.id)!;
      const emptyCtx = {
        isAdmin: false,
        isVisitorAuthenticated: false,
        unlockGrants: new Set<string>(),
      };
      expect(
        hasContentAccess({
          targetType: "post",
          id: lockedPost.id,
          visibility: meta.visibility,
          accessPasswordHash: meta.accessPasswordHash,
          context: emptyCtx,
        }),
      ).toBe(false);

      const grantKey = makeUnlockGrantKey(
        "post",
        lockedPost.id,
        meta.accessPasswordHash,
      );
      const cookieHeader = buildContentUnlockCookieHeader(null, grantKey);
      const cookieVal = decodeURIComponent(
        cookieHeader.split(";")[0]!.split("=")[1]!,
      );
      expect(
        hasContentAccess({
          targetType: "post",
          id: lockedPost.id,
          visibility: meta.visibility,
          accessPasswordHash: meta.accessPasswordHash,
          context: {
            isAdmin: false,
            isVisitorAuthenticated: false,
            unlockGrants: parseUnlockCookie(cookieVal),
          },
        }),
      ).toBe(true);

      // Rotating the passphrase invalidates the old unlock cookie automatically
      posts.update(lockedPost.id, { accessPassword: "new-passphrase" });
      const rotatedMeta = posts.getAccessMetaById(lockedPost.id)!;
      expect(
        hasContentAccess({
          targetType: "post",
          id: lockedPost.id,
          visibility: rotatedMeta.visibility,
          accessPasswordHash: rotatedMeta.accessPasswordHash,
          context: {
            isAdmin: false,
            isVisitorAuthenticated: false,
            unlockGrants: parseUnlockCookie(cookieVal),
          },
        }),
      ).toBe(false);

      // 6. Locked memo masking & search exclusion
      const lockedMemo = memos.create({
        content: "MEMO_SECRET_999 内部想法",
        images: ["https://img.example.com/secret.png"],
        tags: "私密",
        mood: "",
        isPinned: false,
        isPublic: true,
        visibility: "auth",
        accessPassword: "",
        accessHint: "",
      });
      const masked = memos.maskLockedItems([lockedMemo], emptyCtx);
      expect(masked[0]?.locked).toBe(true);
      expect(masked[0]?.content).toBe("");
      expect(masked[0]?.images).toEqual([]);
      expect(search.search({ q: "MEMO_SECRET_999", limit: 10 }).total).toBe(0);
    } finally {
      sqlite.close();
    }
  });

  it("manages bookshelf records and resolves linked reading notes", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const books = createBooksService(db);

      posts.create({
        kind: "note",
        maturity: "budding",
        title: "《数据密集型应用系统设计》读书笔记",
        slug: "ddia-notes",
        summary: "",
        content: "笔记正文",
        cover: "",
        tags: [],
        status: "published",
        visibility: "public",
        accessPassword: "",
        accessHint: "",
        isPinned: false,
      });

      books.create({
        title: "Designing Data-Intensive Applications",
        author: "Martin Kleppmann",
        isbn: "9781449373320",
        cover: "",
        status: "reading",
        rating: 5,
        progress: "第 7 章",
        category: "计算机",
        review: "分布式系统必读经典",
        quote: "Reliability means continuing to work correctly even when things go wrong.",
        noteSlug: "ddia-notes",
        externalUrl: "",
        startedAt: "2026-03",
        finishedAt: "",
        isPinned: true,
        isVisible: true,
        sortOrder: 0,
      });

      const pub = books.listPublic();
      expect(pub.total).toBe(1);
      expect(pub.counts.reading).toBe(1);
      expect(pub.items[0]?.noteHref).toBe("/notes/ddia-notes");
      expect(pub.items[0]?.noteTitle).toBe("《数据密集型应用系统设计》读书笔记");
      expect(books.listReadingForNow(4)).toHaveLength(1);
    } finally {
      sqlite.close();
    }
  });

  it("parses RSS/Atom/JSON feeds safely and aggregates friend blogroll", async () => {
    const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item>
    <title><![CDATA[Hello &amp; World]]></title>
    <link>https://friend.example.com/posts/hello</link>
    <description><![CDATA[<p>RSS <b>summary</b></p>]]></description>
    <pubDate>Tue, 20 May 2026 08:00:00 GMT</pubDate>
  </item>
  <item>
    <title>Bad Link</title>
    <link>javascript:alert(1)</link>
  </item>
</channel></rss>`;

    const parsedRss = parseFriendFeed(rssXml, "https://friend.example.com/");
    expect(parsedRss).toHaveLength(1);
    expect(parsedRss[0]?.title).toBe("Hello & World");
    expect(parsedRss[0]?.summary).toBe("RSS summary");

    const atomXml = `<feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <id>urn:uuid:1</id>
        <title>Atom Entry</title>
        <link rel="alternate" href="/atom-post" />
        <summary>Atom body</summary>
        <updated>2026-05-21T10:00:00Z</updated>
      </entry>
    </feed>`;
    const parsedAtom = parseFriendFeed(atomXml, "https://atom.example.com/");
    expect(parsedAtom).toHaveLength(1);
    expect(parsedAtom[0]?.url).toBe("https://atom.example.com/atom-post");

    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const friends = createFriendsService(db);
      friends.create({
        name: "友邻一号",
        url: "https://1.1.1.1/",
        avatar: "",
        description: "",
        category: "友邻",
        rssUrl: "https://1.1.1.1/rss.xml",
        sortOrder: 0,
        isVisible: true,
      });

      const mockFetch = (async () =>
        new Response(rssXml, {
          status: 200,
          headers: { "content-type": "application/xml" },
        })) as unknown as typeof fetch;

      const syncRes = await friends.syncAllFeeds(mockFetch);
      expect(syncRes.succeeded).toBe(1);
      expect(syncRes.itemsUpserted).toBe(1);

      const feed = friends.listPublicFeed(10);
      expect(feed).toHaveLength(1);
      expect(feed[0]?.friendName).toBe("友邻一号");
      expect(feed[0]?.title).toBe("Hello & World");
    } finally {
      sqlite.close();
    }
  });

  it("handles Newsletter double opt-in, broadcast, and unsubscribe", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      createSettingsService(db).upsertMany({
        settings: { "site.title": "木樨书房" },
      });
      const mailer = createCommentMailerStore(db);
      mailer.update({
        emailEnabled: true,
        emailProvider: "resend",
        emailEndpoint: "",
        emailApiKey: "re_test_123456",
        emailFrom: "noreply@example.com",
        emailFromName: "Folio",
        emailReplyTo: "",
      });

      const posts = createPostsService(db);
      const pubPost = posts.create({
        kind: "post",
        maturity: null,
        title: "春夜书房随笔",
        slug: "spring-night-study",
        summary: "一篇随笔摘要",
        content: "正文内容",
        cover: "",
        tags: [],
        status: "published",
        visibility: "public",
        accessPassword: "",
        accessHint: "",
        isPinned: false,
      });

      const sentPayloads: Array<{ to: string[]; subject: string; text: string }> =
        [];
      const mockFetch = (async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          to: string[];
          subject: string;
          text: string;
        };
        sentPayloads.push(body);
        return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 });
      }) as unknown as typeof fetch;

      const newsletter = createNewsletterService(db);
      const subRes = await newsletter.subscribe(
        { email: "reader@example.com", honeypot: "" },
        mockFetch,
      );
      expect(subRes.status).toBe("pending");
      expect(sentPayloads).toHaveLength(1);
      expect(sentPayloads[0]!.subject).toContain("[木樨书房]");

      // Extract confirmation token from sent email text
      const tokenMatch = /token=([A-Za-z0-9_-]+)/.exec(sentPayloads[0]!.text);
      expect(tokenMatch?.[1]).toBeTruthy();
      expect(newsletter.confirm(tokenMatch![1]!).ok).toBe(true);

      const broadcast = await newsletter.broadcastPost(
        { postId: pubPost.id, customSubject: "", introNote: "春季问候" },
        mockFetch,
      );
      expect(broadcast.recipientCount).toBe(1);
      expect(broadcast.sentCount).toBe(1);
      expect(sentPayloads).toHaveLength(2);
      expect(sentPayloads[1]!.subject).toContain("[木樨书房]");

      const unsubMatch = /unsubscribe\?token=([A-Za-z0-9_-]+)/.exec(
        sentPayloads[1]!.text,
      );
      expect(unsubMatch?.[1]).toBeTruthy();

      // Standalone page broadcast uses /<slug> rather than /posts/<slug>
      const pubPage = posts.create({
        kind: "page",
        maturity: null,
        title: "更新日志",
        slug: "changelog",
        summary: "站点日志",
        content: "日志正文",
        cover: "",
        tags: [],
        status: "published",
        visibility: "public",
        accessPassword: "",
        accessHint: "",
        isPinned: false,
      });
      await newsletter.broadcastPost(
        { postId: pubPage.id, customSubject: "", introNote: "" },
        mockFetch,
      );
      expect(sentPayloads[2]!.text).toContain("/changelog");
      expect(sentPayloads[2]!.text).not.toContain("/posts/changelog");

      expect(newsletter.unsubscribe(unsubMatch![1]!).ok).toBe(true);
      expect(newsletter.getAdminOverview().stats.active).toBe(0);

      // Stats count all subscribers in SQL rather than truncating at the 200-row list limit
      const insertSub = sqlite.prepare(
        `INSERT INTO "newsletter_subscriber" ("email","status","confirm_token_hash","unsubscribe_token","created_at","updated_at")
         VALUES (?, 'active', '', ?, ?, ?)`,
      );
      const nowMs = Date.now();
      for (let i = 0; i < 205; i++) {
        insertSub.run(`sub${i}@example.com`, `tok-${i}`, nowMs, nowMs);
      }
      const overview = newsletter.getAdminOverview();
      expect(overview.subscribers).toHaveLength(200);
      expect(overview.stats.active).toBe(205);
      expect(overview.stats.unsubscribed).toBe(1);
    } finally {
      sqlite.close();
    }
  });

  it("resolves 301/302 redirects, blocks reserved/loop paths, and tracks 404 logs in analytics", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const redirects = createRedirectsService(db);
      const reactions = createReactionsService(db);

      expect(
        createRedirectInput.safeParse({
          sourcePath: "/admin/hack",
          targetUrl: "https://evil.example.com",
        }).success,
      ).toBe(false);

      expect(
        createRedirectInput.safeParse({
          sourcePath: "/go/loop",
          targetUrl: "/go/loop",
        }).success,
      ).toBe(false);

      redirects.recordNotFound("/posts/old-slug", "google.com");
      redirects.recordNotFound("/posts/old-slug", "bing.com");
      const summaryBefore = reactions.getAnalyticsSummary(14);
      expect(summaryBefore.topNotFound?.[0]?.path).toBe("/posts/old-slug");
      expect(summaryBefore.topNotFound?.[0]?.hitCount).toBe(2);

      const rule = redirects.create(
        createRedirectInput.parse({
          sourcePath: "/posts/old-slug",
          targetUrl: "/posts/new-slug",
          statusCode: 301,
          note: "改名迁移",
        }),
      );
      // Creating a redirect automatically cleans that path out of 404 log
      expect(redirects.listTopNotFound()).toHaveLength(0);

      const matched = redirects.resolve("/posts/old-slug/");
      expect(matched?.targetUrl).toBe("/posts/new-slug");
      expect(matched?.statusCode).toBe(301);
      redirects.recordHit(rule.id);
      expect(redirects.listAdmin()[0]?.hitCount).toBe(1);
    } finally {
      sqlite.close();
    }
  });
});
