import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createBookInput } from "@/server/modules/books/contracts";
import { createRedirectInput } from "@/server/modules/redirects/contracts";
import { createRedirectsService } from "@/server/modules/redirects/service";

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

describe("Security & read-only audit regressions", () => {
  it("resolveWebAuthnRpAndOrigins ignores untrusted client Origin headers", async () => {
    vi.resetModules();
    const { resolveWebAuthnRpAndOrigins } = await import(
      "@/server/modules/auth/passkey"
    );

    const spoofedReq = new Request(
      "https://blog.example.com/api/auth/passkey/login",
      {
        headers: {
          host: "blog.example.com",
          origin: "https://evil.attacker.com",
        },
      },
    );
    const spoofed = resolveWebAuthnRpAndOrigins(spoofedReq);
    expect(spoofed.allowedOrigins.has("https://evil.attacker.com")).toBe(false);
    expect(spoofed.allowedOrigins.has("https://blog.example.com")).toBe(true);
    expect(spoofed.rpId).toBe("blog.example.com");

    const trustedReq = new Request(
      "https://blog.example.com/api/auth/passkey/login",
      {
        headers: {
          host: "blog.example.com",
          origin: "https://blog.example.com",
        },
      },
    );
    const trusted = resolveWebAuthnRpAndOrigins(trustedReq);
    expect(trusted.rpId).toBe("blog.example.com");
  });

  it("blocks backslash open-redirect, control chars, and invalid protocols in redirect & book URLs", () => {
    const badTargets = [
      "//evil.com/phish",
      "/\\evil.com/phish",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "https://example.com/\r\nX-Injected: 1",
      "https://",
    ];
    for (const targetUrl of badTargets) {
      expect(
        createRedirectInput.safeParse({
          sourcePath: "/go/test",
          targetUrl,
        }).success,
      ).toBe(false);
    }

    expect(
      createRedirectInput.safeParse({
        sourcePath: "/go/bad\\path",
        targetUrl: "/posts/hello",
      }).success,
    ).toBe(false);

    expect(
      createRedirectInput.safeParse({
        sourcePath: "/go/valid",
        targetUrl: "https://example.com/path?a=1",
      }).success,
    ).toBe(true);

    expect(
      createBookInput.safeParse({
        title: "测试书籍",
        externalUrl: "/\\evil.com",
      }).success,
    ).toBe(false);

    expect(
      createBookInput.safeParse({
        title: "测试书籍",
        cover: "//evil.com/a.png",
      }).success,
    ).toBe(false);

    expect(
      createBookInput.safeParse({
        title: "测试书籍",
        cover: "/m/covers/book.webp",
        externalUrl: "https://book.douban.com/subject/12345/",
      }).success,
    ).toBe(true);
  });

  it("requires Cookie admin session (rejects Bearer-only requests) on newsletter overview and export/import routes", async () => {
    vi.resetModules();
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ get: () => undefined }),
      headers: async () =>
        new Headers({ authorization: "Bearer some-bot-token-not-a-session" }),
    }));

    const { GET: getNewsletter } = await import(
      "@/app/api/admin/newsletter/route"
    );
    const { GET: exportPosts } = await import(
      "@/app/api/admin/posts/export/route"
    );
    const { POST: importPosts } = await import(
      "@/app/api/admin/posts/import/route"
    );
    const { GET: exportBookmarks } = await import(
      "@/app/api/admin/bookmarks/export/route"
    );
    const { POST: importBookmarks } = await import(
      "@/app/api/admin/bookmarks/import/route"
    );

    const makeBearerGet = (url: string, ip: string) =>
      new Request(url, {
        headers: {
          authorization: "Bearer some-bot-token-not-a-session",
          "x-real-ip": ip,
        },
      });

    const makeBearerPost = (url: string, ip: string) =>
      new Request(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://blog.example.com",
          host: "blog.example.com",
          authorization: "Bearer some-bot-token-not-a-session",
          "x-real-ip": ip,
        },
        body: JSON.stringify({}),
      });

    const r1 = await getNewsletter(
      makeBearerGet("https://blog.example.com/api/admin/newsletter", "198.51.100.21"),
    );
    const r2 = await exportPosts(
      makeBearerGet("https://blog.example.com/api/admin/posts/export", "198.51.100.22"),
    );
    const r3 = await exportBookmarks(
      makeBearerGet("https://blog.example.com/api/admin/bookmarks/export", "198.51.100.23"),
    );
    const r4 = await importPosts(
      makeBearerPost("https://blog.example.com/api/admin/posts/import", "198.51.100.24"),
    );
    const r5 = await importBookmarks(
      makeBearerPost("https://blog.example.com/api/admin/bookmarks/import", "198.51.100.25"),
    );

    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(401);
    expect(r4.status).toBe(401);
    expect(r5.status).toBe(401);
  });

  it("blocks newsletter confirm/unsubscribe writes in SITE_READ_ONLY mode and sets Cache-Control: no-store", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);

    try {
      const now = Date.now();
      sqlite
        .prepare(
          `
          INSERT INTO "newsletter_subscriber" ("email", "status", "confirm_token_hash", "unsubscribe_token", "created_at", "updated_at")
          VALUES ('reader@example.com', 'pending', 'dummyhash', 'unsub-tok-123', ?, ?)
          `,
        )
        .run(now, now);

      process.env.SITE_READ_ONLY = "1";
      vi.resetModules();
      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return { ...actual, getDb: () => db, getSqlite: () => sqlite };
      });

      const { GET: confirmGet } = await import(
        "@/app/api/newsletter/confirm/route"
      );
      const { GET: unsubGet } = await import(
        "@/app/api/newsletter/unsubscribe/route"
      );

      const confirmRes = await confirmGet(
        new Request(
          "https://blog.example.com/api/newsletter/confirm?token=any",
          { headers: { "x-real-ip": "198.51.100.31" } },
        ),
      );
      expect(confirmRes.status).toBe(503);
      expect(confirmRes.headers.get("cache-control")).toBe("no-store");

      const unsubRes = await unsubGet(
        new Request(
          "https://blog.example.com/api/newsletter/unsubscribe?token=unsub-tok-123",
          { headers: { "x-real-ip": "198.51.100.32" } },
        ),
      );
      expect(unsubRes.status).toBe(503);
      expect(unsubRes.headers.get("cache-control")).toBe("no-store");

      // DB status remained untouched under read-only mode
      const row = sqlite
        .prepare('SELECT "status" FROM "newsletter_subscriber" WHERE "email" = ?')
        .get("reader@example.com") as { status: string };
      expect(row.status).toBe("pending");

      // In normal mode, invalid token returns 400 + no-store
      delete process.env.SITE_READ_ONLY;
      vi.resetModules();
      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return { ...actual, getDb: () => db, getSqlite: () => sqlite };
      });
      const { GET: confirmNormal } = await import(
        "@/app/api/newsletter/confirm/route"
      );
      const badRes = await confirmNormal(
        new Request(
          "https://blog.example.com/api/newsletter/confirm?token=nonexistent",
          { headers: { "x-real-ip": "198.51.100.33" } },
        ),
      );
      expect(badRes.status).toBe(400);
      expect(badRes.headers.get("cache-control")).toBe("no-store");
    } finally {
      sqlite.close();
    }
  });

  it("resolves redirects without writing hit counters when SITE_READ_ONLY is enabled", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);

    try {
      const redirects = createRedirectsService(db);
      const created = redirects.create(
        createRedirectInput.parse({
          sourcePath: "/go/docs",
          targetUrl: "/posts/architecture",
        }),
      );

      process.env.SITE_READ_ONLY = "1";
      vi.resetModules();
      const { createRedirectsService: createReadOnlyRedirects } = await import(
        "@/server/modules/redirects/service"
      );
      const roService = createReadOnlyRedirects(db);
      const matched = roService.resolve("/go/docs");
      expect(matched?.targetUrl).toBe("/posts/architecture");

      roService.recordHit(created.id);
      const after = roService.listAdmin().find((r) => r.id === created.id);
      expect(after?.hitCount).toBe(0);
    } finally {
      sqlite.close();
    }
  });

  it("isolates password/auth-locked posts, memos, comments, graph, wander pool, and blurred memo text", async () => {
    const sqlite = openDatabase(":memory:");
    runMigrations(sqlite);
    const db = createDb(sqlite);

    try {
      const { createPostsService } = await import("@/server/modules/posts/service");
      const { getPublicKnowledgeGraph } = await import(
        "@/server/modules/posts/graph"
      );
      const { createMemosService } = await import("@/server/modules/memos/service");
      const { createCommentsService } = await import(
        "@/server/modules/comments/service"
      );
      const { media } = await import("@/server/db/schema");
      const { createImagebedService } = await import(
        "@/server/modules/imagebed/service"
      );

      const posts = createPostsService(db);
      const memos = createMemosService(db);
      const comments = createCommentsService(db);
      const imagebed = createImagebedService(db);
      imagebed.saveSettings({
        enabled: true,
        baseUrl: "https://img.example.com",
        publicBaseUrl: "/m",
        apiSecret: "test-secret-token",
      });

      const pub1 = posts.create({
        kind: "post",
        title: "Public Alpha",
        slug: "public-alpha",
        summary: "Public alpha summary",
        content: "Public alpha body",
        cover: "",
        isPinned: false,
        status: "published",
        tags: ["shared-tag"],
      });

      const locked = posts.create({
        kind: "post",
        title: "Secret Note",
        slug: "secret-note",
        summary: "TOP SECRET SUMMARY",
        content: "Links to [[public-alpha]] secretly",
        cover: "",
        isPinned: false,
        status: "published",
        visibility: "password",
        accessPassword: "open-sesame",
        tags: ["shared-tag"],
      });

      const pub2 = posts.create({
        kind: "post",
        title: "Public Beta",
        slug: "public-beta",
        summary: "Public beta summary",
        content: "Public beta body",
        cover: "",
        isPinned: false,
        status: "published",
        tags: ["shared-tag"],
      });

      // Public post navigation/related/backlinks must not leak locked post
      const fetchedPub1 = posts.getPublicBySlug(pub1.slug)!;
      expect(fetchedPub1.backlinks.some((b) => b.id === locked.id)).toBe(false);
      expect((fetchedPub1.related ?? []).some((r) => r.id === locked.id)).toBe(false);
      expect(fetchedPub1.next?.id).toBe(pub2.id);

      // Knowledge graph & wander pool exclude locked posts
      const graph = getPublicKnowledgeGraph(db);
      expect(graph.nodes.some((n) => n.id === locked.id)).toBe(false);
      const wander = posts.listPublicWanderPool();
      expect(wander.some((w) => w.slug === locked.slug)).toBe(false);

      const { invalidateDbCache } = await import(
        "@/server/cache/runtime-cache"
      );

      // Locked memo masks tags & mood; public memo redacts blurred media URLs in content
      db.insert(media)
        .values({
          storage: "imagebed",
          remotePath: "secret/pic.png",
          url: "https://img.example.com/file/secret/pic.png",
          mime: "image/png",
          width: 100,
          height: 100,
          sizeBytes: 1024,
          isBlurred: true,
        })
        .run();
      invalidateDbCache(db, ["media"]);

      const pubMemo = memos.create({
        content: "看看这张受保护图 https://img.example.com/file/secret/pic.png",
        images: [],
        tags: "日常",
        mood: "",
        isPinned: false,
        isPublic: true,
      });
      const lockedMemo = memos.create({
        content: "暗号动态 #内部代号",
        images: [],
        tags: "秘密标签",
        mood: "神秘",
        isPinned: false,
        isPublic: true,
        visibility: "password",
        accessPassword: "memo-pass",
      });

      const publicList = memos.listPublic({ page: 1, size: 10 });
      const foundPubMemo = publicList.items.find((m) => m.id === pubMemo.id)!;
      expect(foundPubMemo.content).not.toContain("secret/pic.png");

      const masked = memos.maskLockedItems(publicList.items, {
        isAdmin: false,
        isVisitorAuthenticated: false,
        unlockGrants: new Set(),
      });
      const maskedLocked = masked.find((m) => m.id === lockedMemo.id)!;
      expect(maskedLocked.locked).toBe(true);
      expect(maskedLocked.content).toBe("");
      expect(maskedLocked.tags).toBe("");
      expect(maskedLocked.tagList).toEqual([]);
      expect(maskedLocked.mood).toBe("");

      // Comments service blocks unauthorized comments on locked post/memo
      expect(() =>
        comments.createPublic(
          {
            targetType: "post",
            targetId: locked.id,
            authorName: "Guest",
            authorEmail: "",
            authorUrl: "",
            honeypot: "",
            content: "Trying to comment on locked post",
          },
          { visitorKey: "v-1" },
        ),
      ).toThrow(/解锁/);

      expect(() =>
        comments.createPublic(
          {
            targetType: "memo",
            targetId: lockedMemo.id,
            authorName: "Guest",
            authorEmail: "",
            authorUrl: "",
            honeypot: "",
            content: "Trying to comment on locked memo",
          },
          { visitorKey: "v-1" },
        ),
      ).toThrow(/解锁/);

      // Route-level checks for GET /api/posts/[slug] and GET /api/comments
      vi.resetModules();
      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return { ...actual, getDb: () => db, getSqlite: () => sqlite };
      });
      vi.doMock("next/headers", () => ({
        cookies: async () => ({ get: () => undefined }),
        headers: async () => new Headers(),
      }));

      const { GET: getPostRoute } = await import(
        "@/app/api/posts/[slug]/route"
      );
      const lockedRes = await getPostRoute(
        new Request("https://blog.example.com/api/posts/secret-note"),
        { params: Promise.resolve({ slug: "secret-note" }) },
      );
      expect(lockedRes.status).toBe(200);
      expect(lockedRes.headers.get("cache-control")).toBe("private, no-store");
      expect(lockedRes.headers.get("vary")).toContain("Cookie");
      const lockedBody = (await lockedRes.json()) as Record<string, unknown>;
      expect(lockedBody.locked).toBe(true);
      expect(lockedBody.summary).toBe("");
      expect(lockedBody.outboundLinks).toEqual([]);
      expect(lockedBody.tags).toEqual([]);

      const { GET: getCommentsRoute } = await import(
        "@/app/api/comments/route"
      );
      const lockedCommentsRes = await getCommentsRoute(
        new Request(
          `https://blog.example.com/api/comments?targetType=post&targetId=${locked.id}`,
        ),
      );
      expect(lockedCommentsRes.status).toBe(403);
    } finally {
      sqlite.close();
    }
  });

  it("enforces Cookie session on /api/admin/anime, blocks case-variant Private.* settings, and sets no-store on oauth status", async () => {
    const { upsertSettingsInput } = await import(
      "@/server/modules/settings/contracts"
    );
    expect(
      upsertSettingsInput.safeParse({
        settings: { "Private.secret": "nope" },
      }).success,
    ).toBe(false);
    expect(
      upsertSettingsInput.safeParse({
        settings: { "PRIVATE.token": "nope" },
      }).success,
    ).toBe(false);

    vi.resetModules();
    vi.doMock("next/headers", () => ({
      cookies: async () => ({ get: () => undefined }),
      headers: async () =>
        new Headers({ authorization: "Bearer some-bot-token-not-a-session" }),
    }));
    const { GET: getAnime, PUT: putAnime } = await import(
      "@/app/api/admin/anime/route"
    );
    const rGet = await getAnime(
      new Request("https://blog.example.com/api/admin/anime", {
        headers: {
          authorization: "Bearer some-bot-token-not-a-session",
          "x-real-ip": "198.51.100.51",
        },
      }),
    );
    const rPut = await putAnime(
      new Request("https://blog.example.com/api/admin/anime", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: "https://blog.example.com",
          host: "blog.example.com",
          authorization: "Bearer some-bot-token-not-a-session",
          "x-real-ip": "198.51.100.52",
        },
        body: JSON.stringify({ accessToken: "stolen" }),
      }),
    );
    expect(rGet.status).toBe(401);
    expect(rPut.status).toBe(401);

    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      vi.resetModules();
      vi.doMock("@/server/db/client", async (importOriginal) => {
        const actual =
          await importOriginal<typeof import("@/server/db/client")>();
        return { ...actual, getDb: () => db, getSqlite: () => sqlite };
      });
      vi.doMock("next/headers", () => ({
        cookies: async () => ({ get: () => undefined }),
        headers: async () => new Headers(),
      }));
      const { GET: getOAuthStatus } = await import(
        "@/app/api/auth/oauth/status/route"
      );
      const statusRes = await getOAuthStatus(
        new Request("https://blog.example.com/api/auth/oauth/status"),
      );
      expect(statusRes.status).toBe(200);
      expect(statusRes.headers.get("cache-control")).toBe("private, no-store");
      expect(statusRes.headers.get("vary")).toContain("Cookie");
    } finally {
      sqlite.close();
    }
  });
});
