import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isSafeHttpUrl, isSafeInternalOrHttpUrl } from "@/lib/safe-url";
import {
  hasContentAccess,
  hashContentPasswordSync,
  makeUnlockGrantKey,
  parseUnlockCookie,
  serializeUnlockCookieValue,
} from "@/server/auth/content-unlock";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import {
  album,
  friendLink,
  imagebedSetting,
  media,
  musicTrack,
  photo,
} from "@/server/db/schema";
import { handle } from "@/server/http/handler";
import { compileLatexToMathMlHast } from "@/server/markdown/mathml";
import { renderMermaidToSvgHast } from "@/server/markdown/mermaid";
import { createAlbumInput } from "@/server/modules/albums/contracts";
import { exportReadableSiteArchive } from "@/server/modules/backup/system-ops";
import { createBookmarkInput } from "@/server/modules/bookmarks/contracts";
import { runDeadLinkScan } from "@/server/modules/bookmarks/dead-links";
import { createBookmarksService } from "@/server/modules/bookmarks/service";
import { createFriendInput } from "@/server/modules/friends/contracts";
import { createFriendsService } from "@/server/modules/friends/service";
import { scanMediaReferences } from "@/server/modules/media/references";
import { createMemoInput } from "@/server/modules/memos/contracts";
import { createMemosService } from "@/server/modules/memos/service";
import { createNewsletterService } from "@/server/modules/newsletter/service";
import { createPortabilityService } from "@/server/modules/portability/service";
import { createPostInput } from "@/server/modules/posts/contracts";
import { getPublicPostPreview } from "@/server/modules/posts/graph";
import { createPostsService } from "@/server/modules/posts/service";
import { createReactionsService } from "@/server/modules/reactions/service";
import { createRedirectsService } from "@/server/modules/redirects/service";
import { createSearchService } from "@/server/modules/search/service";
import { createSeriesService } from "@/server/modules/series/service";
import { navTabItemSchema } from "@/server/modules/settings/contracts";
import { createTaxonomyService } from "@/server/modules/taxonomy/service";
import { syncFriendFeedsSqlite } from "@/server/storage/friend-feed";
import {
  probeExternalLink,
  sendPinnedHttpProbe,
} from "@/server/storage/link-probe";

const originalReadOnly = process.env.SITE_READ_ONLY;

afterEach(() => {
  if (originalReadOnly === undefined) {
    delete process.env.SITE_READ_ONLY;
  } else {
    process.env.SITE_READ_ONLY = originalReadOnly;
  }
  vi.resetModules();
  vi.clearAllMocks();
});

describe("2026-12-29 full-project audit regressions (P1–P3)", () => {
  it("P1-1: sendPinnedHttpProbe succeeds on Node 20+ sockets and stops reading GET bodies early; blocks IPv6 bracket SSRF", async () => {
    let bytesSent = 0;
    const server = http.createServer((req, res) => {
      if (req.method === "HEAD") {
        res.writeHead(405);
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      const chunk = Buffer.alloc(64 * 1024, 65);
      // Write first chunk and wait before sending more; probe must destroy socket immediately
      res.write(chunk, () => {
        bytesSent += chunk.length;
      });
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;

    try {
      const target = new URL(`http://example.com:${port}/huge`);
      const headRes = await sendPinnedHttpProbe(
        target,
        "127.0.0.1",
        4,
        "HEAD",
        3000,
      );
      expect(headRes.status).toBe(405);

      const getRes = await sendPinnedHttpProbe(
        target,
        "127.0.0.1",
        4,
        "GET",
        3000,
      );
      expect(getRes.status).toBe(200);
      expect(bytesSent).toBeLessThanOrEqual(64 * 1024);
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // IPv6 bracketed loopback / ULA / mapped IPv4 must be rejected even with injected fetcher
    const neverCalled = vi.fn(async () => new Response("", { status: 200 }));
    for (const bad of [
      "http://[::1]:3000/",
      "http://[::ffff:127.0.0.1]/",
      "http://[fd00::1]/secret",
      "http://[fe80::1]/meta",
    ]) {
      const r1 = await probeExternalLink(bad, { fetcher: neverCalled });
      expect(r1.ok).toBe(false);
      const r2 = await probeExternalLink(bad);
      expect(r2.ok).toBe(false);
    }
    expect(neverCalled).not.toHaveBeenCalled();

    // Friends submitApplication & importOpml also reject IPv6 bracketed loopback
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const friends = createFriendsService(db);
      expect(() =>
        friends.submitApplication({
          name: "Local",
          url: "http://[::1]:3000/",
          avatar: "",
          description: "ssrf",
          rssUrl: "",
          applicantEmail: "",
          honeypot: "",
          turnstileToken: "",
        }),
      ).toThrow();

      const opmlRes = friends.importOpml({
        xml: `<?xml version="1.0"?><opml version="2.0"><body><outline text="Bad" htmlUrl="http://[::1]:3000/" /></body></opml>`,
      });
      expect(opmlRes.imported).toBe(0);
      expect(opmlRes.failed).toBe(1);
    } finally {
      sqlite.close();
    }
  });

  it("P1-2: friends listPublic() strips applicantEmail, reviewNote, and internal probe errors", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const friends = createFriendsService(db);
      const pending = friends.submitApplication({
        name: "清灯书屋",
        url: "https://qingdeng.example.org/",
        avatar: "",
        description: "读书随笔",
        rssUrl: "https://qingdeng.example.org/rss.xml",
        applicantEmail: "private-owner@qingdeng.example.org",
        honeypot: "",
        turnstileToken: "",
      });
      friends.update(pending.id, {
        status: "approved",
        isVisible: true,
        reviewNote: "内部核验备注：已确认回链",
      });

      const adminRows = friends.listAdmin();
      expect(adminRows[0]?.applicantEmail).toBe(
        "private-owner@qingdeng.example.org",
      );
      expect(adminRows[0]?.reviewNote).toBe("内部核验备注：已确认回链");

      const publicRows = friends.listPublic();
      expect(publicRows).toHaveLength(1);
      const pubObj = publicRows[0] as unknown as Record<string, unknown>;
      expect("applicantEmail" in pubObj).toBe(false);
      expect("reviewNote" in pubObj).toBe(false);
      expect("rssLastError" in pubObj).toBe(false);
      expect("lastCheckError" in pubObj).toBe(false);
      expect("lastStatusCode" in pubObj).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("P1-3: blurred media original URLs are redacted across newsletter, posts, search, and hover preview", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const now = new Date();
      db.insert(imagebedSetting)
        .values({
          id: 1,
          enabled: true,
          baseUrl: "https://imgbed.example.com",
          publicBaseUrl: "/m",
          authMode: "token",
          apiSecretEnc: "",
          uploadFolder: "folio",
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: imagebedSetting.id,
          set: {
            enabled: true,
            baseUrl: "https://imgbed.example.com",
            publicBaseUrl: "/m",
            updatedAt: now,
          },
        })
        .run();

      const insertedMedia = db
        .insert(media)
        .values({
          remotePath: "folio/secret-photo.jpg",
          url: "https://imgbed.example.com/file/folio/secret-photo.jpg",
          mime: "image/jpeg",
          sizeBytes: 1024,
          width: 800,
          height: 600,
          uploadFolder: "folio",
          isBlurred: true,
          createdAt: now,
        })
        .returning()
        .get()!;

      const rawUrl = "https://imgbed.example.com/file/folio/secret-photo.jpg";
      const expectedBlur = `/api/media/file/${insertedMedia.id}?variant=blur`;

      const posts = createPostsService(db);
      const created = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "旅途照片测试",
          slug: "blur-leak-test",
          summary: `封面原链 ${rawUrl} 关键词测试`,
          content: `正文记录 ![私密图](${rawUrl}) 更多旅途文字关键词测试`,
          status: "published",
          visibility: "public",
        }),
      );

      const memos = createMemosService(db);
      memos.create(
        createMemoInput.parse({
          content: `今天拍了 ![暗房](${rawUrl}) 关键词测试`,
          isPublic: true,
        }),
      );

      // 1. Posts listPublic summary redaction
      const list = posts.listPublic({ page: 1, size: 10 });
      expect(list.items[0]?.summary).not.toContain(rawUrl);
      expect(list.items[0]?.summary).toContain(expectedBlur);

      // 2. Hover preview redaction
      const preview = getPublicPostPreview(db, "blur-leak-test");
      expect(preview?.excerpt).not.toContain(rawUrl);

      // 3. Search service redaction (posts + memos)
      const search = createSearchService(sqlite);
      const searchRes = search.search({ q: "关键词测试", limit: 10 });
      for (const hit of searchRes.items) {
        expect(hit.summary).not.toContain(rawUrl);
        expect(hit.snippet).not.toContain(rawUrl);
      }

      // 4. Newsletter digest, post issue, and custom issue redaction
      const newsletter = createNewsletterService(db);
      const digest = newsletter.generateMonthlyDigest(30);
      expect(digest.markdown).not.toContain(rawUrl);

      const postIssue = await newsletter.composeIssue({
        mode: "post",
        postId: created.id,
        customSubject: "",
        introNote: "",
        markdownBody: "",
      });
      expect(postIssue.htmlTemplate).not.toContain(rawUrl);
      expect(postIssue.textTemplate).not.toContain(rawUrl);

      const customIssue = await newsletter.composeIssue({
        mode: "custom",
        customSubject: "月报测试",
        introNote: `导语 ${rawUrl}`,
        markdownBody: `正文 ![秘照](${rawUrl})`,
      });
      expect(customIssue.htmlTemplate).not.toContain(rawUrl);
      expect(customIssue.textTemplate).not.toContain(rawUrl);
      expect(customIssue.htmlTemplate).toContain(expectedBlur);
    } finally {
      sqlite.close();
    }
  });

  it("P1-4: high-sensitivity bulk/probe/config admin routes reject Bearer-only tokens (requireAdminSession)", async () => {
    vi.resetModules();
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ get: () => undefined }),
      headers: async () =>
        new Headers({ authorization: "Bearer some-bot-token-not-a-session" }),
    }));

    const { POST: importOpml } = await import(
      "@/app/api/admin/friends/import-opml/route"
    );
    const { GET: getLinks, POST: checkLinks } = await import(
      "@/app/api/admin/links/check/route"
    );
    const { POST: checkFriends } = await import(
      "@/app/api/admin/friends/check/route"
    );
    const { PUT: putCommentSettings } = await import(
      "@/app/api/admin/comments/settings/route"
    );
    const { GET: getGames, PUT: putGames } = await import(
      "@/app/api/admin/games/route"
    );
    const { POST: batchPosts } = await import(
      "@/app/api/admin/posts/batch/route"
    );
    const { POST: batchBookmarks } = await import(
      "@/app/api/admin/bookmarks/batch/route"
    );
    const { POST: batchComments } = await import(
      "@/app/api/admin/comments/batch/route"
    );
    const { POST: batchMedia } = await import(
      "@/app/api/admin/media/batch/route"
    );

    const makeReq = (path: string, method = "POST") =>
      new Request(`http://localhost:3000${path}`, {
        method,
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          authorization: "Bearer some-bot-token-not-a-session",
          "content-type": "application/json",
        },
        ...(method === "GET" ? {} : { body: "{}" }),
      });

    const checks = [
      importOpml(makeReq("/api/admin/friends/import-opml")),
      getLinks(makeReq("/api/admin/links/check", "GET")),
      checkLinks(makeReq("/api/admin/links/check")),
      checkFriends(makeReq("/api/admin/friends/check")),
      putCommentSettings(makeReq("/api/admin/comments/settings", "PUT")),
      getGames(makeReq("/api/admin/games", "GET")),
      putGames(makeReq("/api/admin/games", "PUT")),
      batchPosts(makeReq("/api/admin/posts/batch")),
      batchBookmarks(makeReq("/api/admin/bookmarks/batch")),
      batchComments(makeReq("/api/admin/comments/batch")),
      batchMedia(makeReq("/api/admin/media/batch")),
    ];

    const responses = await Promise.all(checks);
    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });

  it("P1-5: restricted posts redact cover/tags/wordCount in listPublic & tag filter, yet keep summary in getPublicBySlug", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const posts = createPostsService(db);
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "暗号私密文",
          slug: "locked-post-meta",
          summary: "这是解锁后可见的导语摘要",
          content: "私密正文内容超过十个字",
          cover: "/m/secret-cover.webp",
          tags: ["私密标签"],
          status: "published",
          visibility: "password",
          accessPassword: "open-sesame",
          accessHint: "芝麻开门",
        }),
      );

      const listed = posts.listPublic({ page: 1, size: 10 });
      expect(listed.items).toHaveLength(1);
      expect(listed.items[0]?.summary).toBe("");
      expect(listed.items[0]?.cover).toBe("");
      expect(listed.items[0]?.tags).toEqual([]);
      expect(listed.items[0]?.wordCount).toBe(0);
      expect(listed.items[0]?.readingTime).toBe(0);

      // Filtering by tag must not reveal locked posts
      const byTag = posts.listPublic({ page: 1, size: 10, tag: "私密标签" });
      expect(byTag.items).toHaveLength(0);

      // Detail lookup preserves summary for unlocked rendering (detail page gates on hasContentAccess)
      const detail = posts.getPublicBySlug("locked-post-meta");
      expect(detail?.summary).toBe("这是解锁后可见的导语摘要");
    } finally {
      sqlite.close();
    }
  });

  it("P1-6: scanMediaReferences matches custom publicBaseUrl prefixes and photo.remotePath", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const now = new Date();
      db.insert(imagebedSetting)
        .values({
          id: 1,
          enabled: true,
          baseUrl: "https://imgbed.example.com",
          publicBaseUrl: "https://cdn.example.com/assets",
          authMode: "token",
          apiSecretEnc: "",
          uploadFolder: "folio",
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: imagebedSetting.id,
          set: {
            enabled: true,
            baseUrl: "https://imgbed.example.com",
            publicBaseUrl: "https://cdn.example.com/assets",
            updatedAt: now,
          },
        })
        .run();

      const m1 = db
        .insert(media)
        .values({
          remotePath: "2026/hero-cover.webp",
          url: "https://imgbed.example.com/file/2026/hero-cover.webp",
          mime: "image/webp",
          sizeBytes: 2048,
          width: 1200,
          height: 800,
          uploadFolder: "2026",
          isBlurred: false,
          createdAt: now,
        })
        .returning()
        .get()!;

      const m2 = db
        .insert(media)
        .values({
          remotePath: "2026/album-shot.webp",
          url: "https://imgbed.example.com/file/2026/album-shot.webp",
          mime: "image/webp",
          sizeBytes: 2048,
          width: 1200,
          height: 800,
          uploadFolder: "2026",
          isBlurred: false,
          createdAt: now,
        })
        .returning()
        .get()!;

      createPostsService(db).create(
        createPostInput.parse({
          kind: "post",
          title: "自定义 CDN 前缀文章",
          slug: "custom-cdn-prefix",
          cover: "https://cdn.example.com/assets/2026/hero-cover.webp",
          content: "正文引用",
          status: "published",
        }),
      );

      const createdAlbum = db
        .insert(album)
        .values({
          title: "测试相册",
          slug: "test-album",
          description: "",
          cover: "",
          sortOrder: 0,
          isPublic: true,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get()!;

      db.insert(photo)
        .values({
          albumId: createdAlbum.id,
          title: "远端路径匹配照片",
          caption: "",
          url: "https://legacy-host.example.net/opaque-id",
          remotePath: "2026/album-shot.webp",
          width: 1200,
          height: 800,
          sizeBytes: 2048,
          mime: "image/webp",
          location: "",
          camera: "",
          takenAt: "",
          sortOrder: 0,
          createdAt: now,
        })
        .run();

      const refs = scanMediaReferences(db, [m1, m2]);
      expect(refs.get(m1.id)?.length).toBeGreaterThan(0);
      expect(refs.get(m2.id)?.length).toBeGreaterThan(0);
    } finally {
      sqlite.close();
    }
  });

  it("P1-7: auto-301 skips unpublish+rename, clears stale redirect on slug reuse, and blocks multi-hop redirect cycles", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const posts = createPostsService(db);
      const redirects = createRedirectsService(db);

      const p = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "原文章",
          slug: "orig-slug",
          content: "正文",
          status: "published",
        }),
      );

      // Unpublish + rename must NOT create a 301 leaking the new draft slug
      posts.update(p.id, { status: "draft", slug: "secret-draft-slug" });
      expect(redirects.resolve("/posts/orig-slug")).toBeNull();

      // Re-publish and rename while staying published -> creates 301
      posts.update(p.id, { status: "published", slug: "slug-v1" });
      posts.update(p.id, { status: "published", slug: "slug-v2" });
      expect(redirects.resolve("/posts/slug-v1")?.targetUrl).toBe(
        "/posts/slug-v2",
      );

      // Publishing a new post reusing slug-v1 clears the conflicting 301 rule
      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "复用旧链接的新文章",
          slug: "slug-v1",
          content: "新正文",
          status: "published",
        }),
      );
      expect(redirects.resolve("/posts/slug-v1")).toBeNull();

      // Multi-hop cycle A -> B -> C -> A must be rejected
      redirects.create({
        sourcePath: "/go/a",
        targetUrl: "/go/b",
        statusCode: 301,
        isEnabled: true,
        note: "",
      });
      redirects.create({
        sourcePath: "/go/b",
        targetUrl: "/go/c",
        statusCode: 301,
        isEnabled: true,
        note: "",
      });
      expect(() =>
        redirects.create({
          sourcePath: "/go/c",
          targetUrl: "/go/a",
          statusCode: 301,
          isEnabled: true,
          note: "",
        }),
      ).toThrow();
    } finally {
      sqlite.close();
    }
  });

  it("P1-8: likeMemo and unlikeMemo enforce hasContentAccess on restricted memos", () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const memos = createMemosService(db);
      const reactions = createReactionsService(db);
      const locked = memos.create(
        createMemoInput.parse({
          content: "加密碎碎念",
          isPublic: true,
          visibility: "password",
          accessPassword: "secret-pass",
        }),
      );

      expect(() => reactions.likeMemo(locked.id, "guest-visitor")).toThrow();
      expect(() => reactions.unlikeMemo(locked.id, "guest-visitor")).toThrow();

      // With valid admin or unlock grant, liking succeeds
      const liked = reactions.likeMemo(locked.id, "guest-visitor", {
        isAdmin: true,
        isVisitorAuthenticated: false,
        unlockGrants: new Set(),
      });
      expect(liked.liked).toBe(true);
      expect(liked.likes).toBe(1);
    } finally {
      sqlite.close();
    }
  });

  it("P2: admin Cache-Control no-store, readonly newsletter/test, safe URLs, CLI friend feed filter, dead-link abort, and MathML depth cap", async () => {
    // P2-1: handle() sets Cache-Control: no-store on /api/admin/* & /api/auth/*
    const adminReq = new Request("http://localhost:3000/api/admin/audit");
    const adminRes = await handle(() => ({ items: [] }), { request: adminReq });
    expect(adminRes.headers.get("cache-control")).toBe("no-store");
    expect(adminRes.headers.get("vary")).toContain("Cookie");

    // P2-2: newsletter/test rejects writes under SITE_READ_ONLY=1
    process.env.SITE_READ_ONLY = "1";
    vi.resetModules();
    const { POST: postNewsletterTest } = await import(
      "@/app/api/admin/newsletter/test/route"
    );
    const roRes = await postNewsletterTest(
      new Request("http://localhost:3000/api/admin/newsletter/test", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ toEmail: "a@example.com", mode: "custom" }),
      }),
    );
    expect(roRes.status).toBe(503);
    delete process.env.SITE_READ_ONLY;

    // P2-3: safe URL validators & contracts reject //, /\, javascript:, control chars
    for (const bad of [
      "//evil.com/x",
      "/\\evil.com/x",
      "javascript:alert(1)",
      "https://example.com/\r\nX: 1",
    ]) {
      expect(isSafeInternalOrHttpUrl(bad)).toBe(false);
      expect(isSafeHttpUrl(bad)).toBe(false);
      expect(
        createPostInput.safeParse({ title: "T", content: "C", cover: bad })
          .success,
      ).toBe(false);
      expect(
        createFriendInput.safeParse({ name: "F", url: "https://a.com", avatar: bad })
          .success,
      ).toBe(false);
      expect(
        createBookmarkInput.safeParse({ url: "https://a.com", icon: bad })
          .success,
      ).toBe(false);
      expect(
        createAlbumInput.safeParse({ title: "A", slug: "a", cover: bad })
          .success,
      ).toBe(false);
      expect(
        createMemoInput.safeParse({ content: "M", images: [bad] }).success,
      ).toBe(false);
      expect(
        navTabItemSchema.safeParse({ id: "t", label: "T", href: bad }).success,
      ).toBe(false);
    }

    // P2-5: syncFriendFeedsSqlite ignores pending/rejected friends even if is_visible = 1
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const now = new Date();
      db.insert(friendLink)
        .values({
          name: "Pending Friend",
          url: "https://pending.example.com/",
          avatar: "",
          description: "",
          category: "友邻",
          rssUrl: "https://pending.example.com/rss.xml",
          sortOrder: 0,
          isVisible: true,
          status: "pending",
          applicantEmail: "",
          reviewNote: "",
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const spyFetch = vi.fn(async () => new Response("", { status: 200 }));
      const syncRes = await syncFriendFeedsSqlite(sqlite, {
        fetcher: spyFetch,
      });
      expect(syncRes.totalFeeds).toBe(0);
      expect(spyFetch).not.toHaveBeenCalled();

      // P2-6: runDeadLinkScan honors pre-aborted AbortSignal
      createBookmarksService(db).create({
        title: "Test",
        url: "https://ok.example.com/",
        description: "",
        category: "工具",
        icon: "",
        tags: "",
        isFeatured: false,
        sortOrder: 0,
        isVisible: true,
      });
      const ac = new AbortController();
      ac.abort();
      const scanRes = await runDeadLinkScan(db, {
        signal: ac.signal,
        fetcher: spyFetch,
      });
      expect(scanRes.totalScanned).toBe(0);
      expect(spyFetch).not.toHaveBeenCalled();
    } finally {
      sqlite.close();
    }

    // P2-7: LatexParser survives deeply nested unbraced commands without stack overflow
    const deepLatex = `${"\\sqrt".repeat(2000)}x`;
    const mathHast = compileLatexToMathMlHast(deepLatex, false);
    expect(mathHast.tagName).toBe("math");
  });

  it("P3: unlock fail-closed & exp enforcement, unique Mermaid markers, skip-import no-orphans, and unassigned tracks in archive", () => {
    // P3-1: fail-closed when visibility=password has empty hash
    expect(
      hasContentAccess({
        targetType: "post",
        id: 1,
        visibility: "password",
        accessPasswordHash: "",
        context: {
          isAdmin: false,
          isVisitorAuthenticated: false,
          unlockGrants: new Set(),
        },
      }),
    ).toBe(false);

    // Signed exp enforcement inside folio_unlock cookie
    const hash = hashContentPasswordSync("pass123");
    const grant = makeUnlockGrantKey("post", 42, hash);
    const cookieVal = serializeUnlockCookieValue([grant], 1_700_000_000);
    expect(parseUnlockCookie(cookieVal, 1_700_000_100).has(grant)).toBe(true);
    // Past 7-day TTL -> rejected server-side
    expect(
      parseUnlockCookie(cookieVal, 1_700_000_000 + 60 * 60 * 24 * 8).size,
    ).toBe(0);

    // P3-3: unique deterministic marker IDs across distinct Mermaid diagrams
    const svgA = JSON.stringify(
      renderMermaidToSvgHast("flowchart LR\nA[Start] --> B[End]"),
    );
    const svgB = JSON.stringify(
      renderMermaidToSvgHast("flowchart TD\nX[One] --> Y[Two]"),
    );
    const idA = svgA.match(/folio-mmd-arrow-[a-z0-9]+/)?.[0];
    const idB = svgB.match(/folio-mmd-arrow-[a-z0-9]+/)?.[0];
    expect(idA).toBeTruthy();
    expect(idB).toBeTruthy();
    expect(idA).not.toBe(idB);

    // P3-2: portability skip does not create orphan category/series & archive includes unassigned tracks
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);
    try {
      const posts = createPostsService(db);
      const taxonomy = createTaxonomyService(db);
      const seriesSvc = createSeriesService(db);
      const portability = createPortabilityService(db);

      posts.create(
        createPostInput.parse({
          kind: "post",
          title: "已有文章",
          slug: "existing-skip-post",
          content: "原正文",
          status: "published",
        }),
      );

      const res = portability.importMarkdown({
        conflictStrategy: "skip",
        files: [
          {
            filename: "existing-skip-post.md",
            content: [
              "---",
              "title: 重复文章",
              "slug: existing-skip-post",
              "category: 孤儿分类测试",
              "series: 孤儿专栏测试",
              "---",
              "内容",
            ].join("\n"),
          },
        ],
      });
      expect(res.skipped).toBe(1);
      expect(taxonomy.listCategories()).toHaveLength(0);
      expect(seriesSvc.listAdmin()).toHaveLength(0);

      // Unassigned music track appears in readable archive
      const now = new Date();
      db.insert(musicTrack)
        .values({
          playlistId: null,
          title: "独立单曲",
          artist: "无名乐手",
          album: "",
          cover: "",
          audioUrl: "https://cdn.example.com/track.mp3",
          durationSeconds: 180,
          sortOrder: 0,
          isVisible: true,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const archive = exportReadableSiteArchive(db, "json");
      const jsonText = archive.buffer.toString("utf8");
      expect(jsonText).toContain("独立单曲");
    } finally {
      sqlite.close();
    }
  });
});
