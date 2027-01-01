import crypto from "node:crypto";
import zlib from "node:zlib";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { friendLink, memo, newsletterSubscriber, tag } from "@/server/db/schema";
import { parseJsonBody } from "@/server/http/body";
import { renderMarkdown } from "@/server/markdown";
import { updateAnimeItemAnnotationSchema } from "@/server/modules/anime/contracts";
import { botSettingsInput, isBlockedWebhookHost } from "@/server/modules/bot/contracts";
import { assertSafeBotWebhookTarget } from "@/server/modules/bot/webhook-guard";
import { createCommentInput } from "@/server/modules/comments/contracts";
import { createCommentsService } from "@/server/modules/comments/service";
import { createFriendsService } from "@/server/modules/friends/service";
import { gameNoteEntrySchema } from "@/server/modules/games/contracts";
import { createMemosService } from "@/server/modules/memos/service";
import { createNewsletterService } from "@/server/modules/newsletter/service";
import { nowEntrySchema } from "@/server/modules/now/contracts";
import { createPortabilityService } from "@/server/modules/portability/service";
import { createPostsService } from "@/server/modules/posts/service";
import { createSearchService } from "@/server/modules/search/service";
import {
  packBackupPayload,
  unpackBackupPayload,
} from "@/server/storage/r2-client";
import { reconcileDatabase } from "@/server/storage/reconcile-core";

describe("P2 regressions (#11-#25)", () => {
  it("#11: excludes password/auth posts from tag.post_count in posts service and reconcileDatabase", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);

      posts.create({
        kind: "post",
        maturity: null,
        title: "Secret Tagged Post",
        slug: "secret-tagged-post",
        summary: "",
        content: "Hidden body",
        cover: "",
        tags: ["secret-only-tag", "shared-tag"],
        status: "published",
        visibility: "password",
        accessPassword: "passphrase-123",
        isPinned: false,
      });

      posts.create({
        kind: "post",
        maturity: null,
        title: "Public Tagged Post",
        slug: "public-tagged-post",
        summary: "",
        content: "Public body",
        cover: "",
        tags: ["shared-tag"],
        status: "published",
        visibility: "public",
        isPinned: false,
      });

      const getTagCount = (slug: string) =>
        db.select({ postCount: tag.postCount }).from(tag).where(eq(tag.slug, slug)).get()
          ?.postCount;

      expect(getTagCount("secret-only-tag")).toBe(0);
      expect(getTagCount("shared-tag")).toBe(1);

      // Corrupt counts manually and confirm reconcileDatabase restores public-only counts
      sqlite.prepare('UPDATE "tag" SET "post_count" = 99').run();
      reconcileDatabase(sqlite);
      expect(getTagCount("secret-only-tag")).toBe(0);
      expect(getTagCount("shared-tag")).toBe(1);
    } finally {
      sqlite.close();
    }
  });

  it("#12: blocks IPv4-mapped IPv6 hex normalization and DNS-resolved metadata IPs for Bot webhooks while keeping Docker hosts", async () => {
    for (const url of [
      "http://[::ffff:169.254.169.254]/latest/meta-data",
      "http://[::ffff:a9fe:a9fe]/latest/meta-data",
      "http://[fd00:ec2::254]/latest/meta-data",
      "http://[fd00:0ec2::0254]/latest/meta-data",
      "http://[fe80::1]/hook",
      "http://169.254.169.254/latest/meta-data",
    ]) {
      expect(
        botSettingsInput.safeParse({ webhookUrl: url }).success,
      ).toBe(false);
      await expect(assertSafeBotWebhookTarget(url)).rejects.toThrow(/云元数据|链路本地/);
    }

    expect(isBlockedWebhookHost("[::ffff:a9fe:a9fe]")).toBe(true);

    // DNS pointing to cloud metadata is blocked
    const metaLookup = (async () => [
      { address: "169.254.169.254", family: 4 },
    ]) as unknown as Parameters<typeof assertSafeBotWebhookTarget>[1] extends infer T
      ? T extends { lookupFn?: infer F }
        ? NonNullable<F>
        : never
      : never;
    await expect(
      assertSafeBotWebhookTarget("http://evil-rebind.example/hook", {
        lookupFn: metaLookup,
      }),
    ).rejects.toThrow(/云元数据/);

    // Internal Docker service hostname resolving to RFC1918 remains allowed
    const dockerLookup = (async () => [
      { address: "172.18.0.5", family: 4 },
    ]) as unknown as typeof metaLookup;
    await expect(
      assertSafeBotWebhookTarget("http://doro-bot:8090/internal/webhooks/comment", {
        lookupFn: dockerLookup,
      }),
    ).resolves.toBeInstanceOf(URL);
  });

  it("#14 & #18: blocks protocol-relative // and /\\ URLs, rejects unsafe import covers, and handles duplicate strategy on locked posts", async () => {
    for (const bad of ["//evil.com/x", "/\\evil.com/x", "javascript:alert(1)"]) {
      expect(
        nowEntrySchema.safeParse({ id: "1", title: "T", url: bad }).success,
      ).toBe(false);
      expect(
        gameNoteEntrySchema.safeParse({ appId: 1, coverUrl: bad }).success,
      ).toBe(false);
      expect(
        updateAnimeItemAnnotationSchema.safeParse({ customCoverUrl: bad }).success,
      ).toBe(false);
    }

    const rendered = await renderMarkdown("![](//evil.com/video.mp4#video)");
    expect(rendered).not.toContain("<video");

    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const portability = createPortabilityService(db);

      posts.create({
        kind: "post",
        maturity: null,
        title: "Existing Locked",
        slug: "existing-locked",
        summary: "",
        content: "Body",
        cover: "",
        tags: [],
        status: "published",
        visibility: "password",
        accessPassword: "strong-password-1",
        isPinned: false,
      });

      // Unsafe cover must be rejected
      const badCoverRes = portability.importMarkdown({
        conflictStrategy: "duplicate",
        files: [
          {
            filename: "bad-cover.md",
            content:
              "---\ntitle: Bad Cover\nslug: bad-cover\ncover: javascript:alert(1)\n---\nHello",
          },
        ],
      });
      expect(badCoverRes.created).toBe(0);
      expect(badCoverRes.failed).toHaveLength(1);
      expect(badCoverRes.failed[0]?.reason).toContain("封面");

      // #18: duplicate strategy against existing password-protected post must create a safe draft copy
      const dupRes = portability.importMarkdown({
        conflictStrategy: "duplicate",
        files: [
          {
            filename: "existing-locked.md",
            content:
              "---\ntitle: Existing Locked\nslug: existing-locked\nstatus: published\nvisibility: password\n---\nImported copy",
          },
        ],
      });
      expect(dupRes.failed).toHaveLength(0);
      expect(dupRes.created).toBe(1);
    } finally {
      sqlite.close();
    }
  });

  it("#15: parseJsonBody aborts oversized chunked bodies without Content-Length", async () => {
    let chunksPulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        if (chunksPulled > 100) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(1024).fill(0x61)); // 1 KB 'a'
      },
    });
    const req = new Request("http://localhost:3000/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit);

    await expect(
      parseJsonBody(req, z.object({}), 4 * 1024),
    ).rejects.toThrow(/过大/);
    // Should abort promptly around 5 chunks instead of draining all 100 chunks
    expect(chunksPulled).toBeLessThan(15);
  });

  it("#16: friend application duplicate check still blocks pending/approved when an older rejected row exists", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const friends = createFriendsService(db);
      const now = new Date();

      // Historical rejected application for the same URL
      db.insert(friendLink)
        .values({
          name: "Old Rejected",
          url: "https://example.org",
          avatar: "",
          description: "",
          category: "友邻",
          rssUrl: "",
          sortOrder: 100,
          isVisible: false,
          status: "rejected",
          applicantEmail: "",
          reviewNote: "",
          createdAt: now,
          updatedAt: now,
        })
        .run();

      // Re-applying once after rejection is allowed
      const applied = friends.submitApplication({
        name: "My Blog",
        url: "https://example.org/",
        avatar: "",
        description: "Hello",
        rssUrl: "",
        applicantEmail: "",
        honeypot: "",
      });
      expect(applied.status).toBe("pending");

      // Second concurrent submission must now be rejected as duplicate pending
      expect(() =>
        friends.submitApplication({
          name: "My Blog Spam",
          url: "https://example.org",
          avatar: "",
          description: "Duplicate",
          rssUrl: "",
          applicantEmail: "",
          honeypot: "",
        }),
      ).toThrow(/待审核/);
    } finally {
      sqlite.close();
    }
  });

  it("#17: newsletter unsubscribe clears confirmTokenHash and confirm requires pending status", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const newsletter = createNewsletterService(db);
      const rawConfirmToken = "confirm-token-secret-12345";
      const tokenHash = crypto
        .createHash("sha256")
        .update(rawConfirmToken)
        .digest("hex");
      const now = new Date();

      db.insert(newsletterSubscriber)
        .values({
          email: "reader@example.com",
          status: "pending",
          confirmTokenHash: tokenHash,
          unsubscribeToken: "unsub-token-12345",
          createdAt: now,
          updatedAt: now,
        })
        .run();

      expect(newsletter.unsubscribe("unsub-token-12345")).toEqual({
        ok: true,
        email: "reader@example.com",
      });

      const afterUnsub = db
        .select()
        .from(newsletterSubscriber)
        .where(eq(newsletterSubscriber.email, "reader@example.com"))
        .get();
      expect(afterUnsub?.status).toBe("unsubscribed");
      expect(afterUnsub?.confirmTokenHash).toBe("");

      // Old confirm link must fail and cannot reactivate unsubscribed user
      expect(newsletter.confirm(rawConfirmToken)).toEqual({ ok: false });
    } finally {
      sqlite.close();
    }
  });

  it("#19: hiding a memo root comment excludes orphaned replies from memo.comment_count", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const memos = createMemosService(db);
      const comments = createCommentsService(db);

      const m = memos.create({
        content: "A public memo",
        tags: "",
        mood: "",
        images: [],
        isPublic: true,
        isPinned: false,
      });

      const root = comments.createPublic(
        createCommentInput.parse({
          targetType: "memo",
          targetId: m.id,
          authorName: "Alice",
          content: "Root comment",
        }),
        { visitorKey: "v1" },
      );

      comments.replyAsAdmin(root.comment.id, "Admin reply");

      const getCount = () =>
        db.select({ c: memo.commentCount }).from(memo).where(eq(memo.id, m.id)).get()?.c;

      expect(getCount()).toBe(2);

      // Moving root comment to pending hides both root and its orphaned reply
      comments.updateStatus(root.comment.id, "pending");
      expect(getCount()).toBe(0);

      // Reconcile must agree with 0 (not 1)
      sqlite.prepare('UPDATE "memo" SET "comment_count" = 99 WHERE "id" = ?').run(m.id);
      reconcileDatabase(sqlite);
      expect(getCount()).toBe(0);
    } finally {
      sqlite.close();
    }
  });

  it("#20: FLB2 uses unique salt per encryption, reads legacy FLB1, and blocks plaintext downgrade", () => {
    const raw = Buffer.from("SQLite format 3\0test-payload".repeat(20), "utf8");
    const a = packBackupPayload(raw, "pass-1");
    const b = packBackupPayload(raw, "pass-1");
    expect(a.payload.subarray(0, 4).toString("ascii")).toBe("FLB2");
    expect(a.payload.equals(b.payload)).toBe(false);
    expect(unpackBackupPayload(a.payload, "pass-1").equals(raw)).toBe(true);

    // Construct legacy FLB1 ciphertext to prove backward compatibility
    const compressed = zlib.gzipSync(raw, { level: 6 });
    const v1Key = crypto
      .createHash("sha256")
      .update("folio-r2-backup-aes256:legacy-pass")
      .digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", v1Key, iv);
    const ct = Buffer.concat([cipher.update(compressed), cipher.final()]);
    const legacyPayload = Buffer.concat([
      Buffer.from("FLB1", "ascii"),
      iv,
      cipher.getAuthTag(),
      ct,
    ]);
    expect(unpackBackupPayload(legacyPayload, "legacy-pass").equals(raw)).toBe(
      true,
    );

    // Plaintext gzip must be refused when encryptKey is configured
    expect(() => unpackBackupPayload(compressed, "legacy-pass")).toThrow(
      /未加密/,
    );
  });

  it("#25.1: search snippet highlighting never corrupts HTML entities", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const search = createSearchService(sqlite);

      posts.create({
        kind: "post",
        maturity: null,
        title: 'Ampersand & Quotes "Sample"',
        slug: "entity-highlight-test",
        summary: 'Alpha & Beta "amp" <tag>',
        content: 'Alpha & Beta "amp" <tag>',
        cover: "",
        tags: [],
        status: "published",
        isPinned: false,
      });

      const res = search.search({ q: "amp", kind: "post", limit: 10 });
      const snippet = res.items[0]?.snippet ?? "";
      expect(snippet).toContain("&amp;");
      expect(snippet).toContain("&quot;");
      expect(snippet).toContain("&lt;tag&gt;");
      expect(snippet).toContain("<mark>amp</mark>");
      expect(snippet).not.toContain("&<mark>");
    } finally {
      sqlite.close();
    }
  });
});
