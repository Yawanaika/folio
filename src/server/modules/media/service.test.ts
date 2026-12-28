import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { parseBlurredMediaUrl } from "@/lib/media-blur";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import {
  book,
  bookmark,
  media,
  musicPlaylist,
  post,
  postDraft,
  series,
  user,
} from "@/server/db/schema";
import { createImagebedService } from "@/server/modules/imagebed";
import {
  createSiteMediaRewriter,
  generateBlurredPreview,
  redactBlurredUrlsInText,
} from "./blur";
import { createMediaService } from "./service";

describe("media service + sharp image validation", () => {
  it("validates PNG via sharp, uploads via imagebed, rejects SVG, and supports remote delete", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const imagebed = createImagebedService(db);
      imagebed.saveSettings({
        enabled: true,
        baseUrl: "https://img.example.com",
        authMode: "token",
        apiSecret: "token-abc",
        clearApiSecret: false,
        uploadChannel: "cfr2",
        channelName: "",
        uploadFolder: "folio",
      });

      const deletedPaths: string[] = [];
      const mediaService = createMediaService(db, {
        upload: async (_config, input) => ({
          url: `https://img.example.com/file/folio/${input.filename}`,
          remotePath: `folio/${input.filename}`,
        }),
        deleteRemote: async (_config, remotePath) => {
          deletedPaths.push(remotePath);
          return { deleted: true, alreadyGone: false };
        },
      });

      const pngBuffer = await sharp({
        create: {
          width: 4,
          height: 3,
          channels: 4,
          background: { r: 20, g: 40, b: 80, alpha: 1 },
        },
      })
        .png()
        .toBuffer();

      const uploaded = await mediaService.uploadImage(pngBuffer);
      expect(uploaded.mime).toBe("image/png");
      expect(uploaded.width).toBe(4);
      expect(uploaded.height).toBe(3);
      expect(uploaded.url).toMatch(/^https:\/\/img\.example\.com\/file\/folio\//);

      const list = mediaService.list({ page: 1, size: 10 });
      expect(list.total).toBe(1);

      const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      await expect(mediaService.uploadImage(svgPayload)).rejects.toThrow(/SVG/);

      const removed = await mediaService.delete(uploaded.id, {
        deleteRemote: true,
      });
      expect(removed.remoteDeleted).toBe(true);
      expect(deletedPaths).toEqual([uploaded.remotePath]);
      expect(mediaService.list({ page: 1, size: 10 }).total).toBe(0);
    } finally {
      sqlite.close();
    }
  });

  it("validates MP4 and WebM video uploads via magic bytes and filters media by type", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const imagebed = createImagebedService(db);
      imagebed.saveSettings({
        enabled: true,
        baseUrl: "https://img.example.com",
        authMode: "token",
        apiSecret: "token-abc",
        clearApiSecret: false,
        uploadChannel: "cfr2",
        channelName: "",
        uploadFolder: "folio",
      });

      const mediaService = createMediaService(db, {
        upload: async (_config, input) => ({
          url: `https://img.example.com/file/folio/${input.filename}`,
          remotePath: `folio/${input.filename}`,
        }),
      });

      const pngBuffer = await sharp({
        create: {
          width: 4,
          height: 3,
          channels: 4,
          background: { r: 20, g: 40, b: 80, alpha: 1 },
        },
      })
        .png()
        .toBuffer();

      const mp4Buffer = Buffer.from([
        0x00, 0x00, 0x00, 0x18, // box size 24
        0x66, 0x74, 0x79, 0x70, // "ftyp"
        0x69, 0x73, 0x6f, 0x6d, // "isom"
        0x00, 0x00, 0x02, 0x00,
        0x69, 0x73, 0x6f, 0x6d,
        0x6d, 0x70, 0x34, 0x31,
      ]);

      const webmBuffer = Buffer.concat([
        Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]),
        Buffer.from("webm"),
        Buffer.alloc(16),
      ]);

      const uploadedImg = await mediaService.uploadMedia(pngBuffer);
      const uploadedMp4 = await mediaService.uploadMedia(mp4Buffer);
      const uploadedWebm = await mediaService.uploadMedia(webmBuffer);

      expect(uploadedImg.mime).toBe("image/png");
      expect(uploadedMp4.mime).toBe("video/mp4");
      expect(uploadedMp4.url).toMatch(/\.mp4$/);
      expect(uploadedWebm.mime).toBe("video/webm");
      expect(uploadedWebm.url).toMatch(/\.webm$/);

      expect(mediaService.list({ page: 1, size: 10, type: "all" }).total).toBe(3);
      expect(mediaService.list({ page: 1, size: 10, type: "image" }).total).toBe(1);
      expect(mediaService.list({ page: 1, size: 10, type: "video" }).total).toBe(2);

      await expect(
        mediaService.uploadMedia(Buffer.from("not a valid media file")),
      ).rejects.toThrow();

      // Same-origin publicBaseUrl ("/m") rewrites newly uploaded & existing media URLs
      imagebed.saveSettings({
        enabled: true,
        baseUrl: "https://img.example.com",
        publicBaseUrl: "/m",
        authMode: "token",
        apiSecret: "",
        clearApiSecret: false,
        uploadChannel: "cfr2",
        channelName: "",
        uploadFolder: "folio",
      });
      const rewrittenList = mediaService.list({ page: 1, size: 10 });
      expect(rewrittenList.items.every((item) => item.url.startsWith("/m/folio/"))).toBe(true);
    } finally {
      sqlite.close();
    }
  });

  it("syncs remote imagebed files, preserves blur flags, supports batch updates, and protects blurred URLs", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const imagebed = createImagebedService(db);
      imagebed.saveSettings({
        enabled: true,
        baseUrl: "https://img.example.com",
        publicBaseUrl: "/m",
        authMode: "token",
        apiSecret: "token-sync",
        clearApiSecret: false,
        uploadChannel: "cfr2",
        channelName: "",
        uploadFolder: "folio",
        defaultBlur: false,
      });

      let remoteBatch = [
        {
          remotePath: "folio/secret.png",
          url: "https://img.example.com/file/folio/secret.png",
          mime: "image/png",
          width: 1200,
          height: 800,
          sizeBytes: 42000,
          uploadChannel: "cfr2",
          uploadFolder: "folio",
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
        },
        {
          remotePath: "folio/clip.mp4",
          url: "https://img.example.com/file/folio/clip.mp4",
          mime: "video/mp4",
          width: 0,
          height: 0,
          sizeBytes: 500000,
          uploadChannel: "cfr2",
          uploadFolder: "folio",
          createdAt: new Date("2026-01-02T00:00:00.000Z"),
        },
        {
          remotePath: "folio/ignore.svg",
          url: "https://img.example.com/file/folio/ignore.svg",
          mime: "image/svg+xml",
          width: 0,
          height: 0,
          sizeBytes: 120,
          uploadChannel: "cfr2",
          uploadFolder: "folio",
          createdAt: new Date("2026-01-03T00:00:00.000Z"),
        },
      ];

      const mediaService = createMediaService(db, {
        listRemote: async () => remoteBatch,
      });

      // 1. Initial sync inserts image + video and skips SVG
      const firstSync = await mediaService.syncFromImagebed({
        folder: "folio",
        defaultBlur: true,
      });
      expect(firstSync).toEqual({
        scanned: 3,
        inserted: 2,
        updated: 0,
        pruned: 0,
        skipped: 1,
      });

      const listAll = mediaService.list({ page: 1, size: 10 });
      const secretImg = listAll.items.find((i) => i.remotePath === "folio/secret.png")!;
      const clipVid = listAll.items.find((i) => i.remotePath === "folio/clip.mp4")!;
      expect(secretImg.isBlurred).toBe(true);
      expect(secretImg.url).toBe("/m/folio/secret.png");
      expect(clipVid.isBlurred).toBe(false); // Videos are never blurred

      // 2. Site rewriter replaces blurred URLs with /api/media/file/<id>?variant=blur
      const siteRewriter = createSiteMediaRewriter(db);
      const rewrittenFromProxy = siteRewriter.rewrite("/m/folio/secret.png");
      const rewrittenFromUpstream = siteRewriter.rewrite(
        "https://img.example.com/file/folio/secret.png",
      );
      expect(rewrittenFromProxy).toBe(`/api/media/file/${secretImg.id}?variant=blur`);
      expect(rewrittenFromUpstream).toBe(`/api/media/file/${secretImg.id}?variant=blur`);
      expect(parseBlurredMediaUrl(rewrittenFromProxy)).toEqual({
        mediaId: secretImg.id,
        blurUrl: `/api/media/file/${secretImg.id}?variant=blur`,
        fullUrl: `/api/media/file/${secretImg.id}`,
      });
      expect(siteRewriter.rewrite("/m/folio/clip.mp4")).toBe("/m/folio/clip.mp4");

      // 3. Re-sync preserves existing blur flag and prunes deleted remote items when requested
      remoteBatch = [remoteBatch[0]!];
      const secondSync = await mediaService.syncFromImagebed({
        folder: "folio",
        pruneMissing: true,
        defaultBlur: false,
      });
      expect(secondSync).toEqual({
        scanned: 1,
        inserted: 0,
        updated: 0,
        pruned: 1,
        skipped: 0,
      });
      expect(mediaService.getById(secretImg.id)?.isBlurred).toBe(true);
      expect(mediaService.getById(clipVid.id)).toBeNull();

      // 3b. Truncated sync or pruneMissing must never delete blur-protected records
      const truncatedSync = await createMediaService(db, {
        listRemote: async () => ({ files: [], truncated: true }),
      }).syncFromImagebed({
        folder: "folio",
        pruneMissing: true,
      });
      expect(truncatedSync.pruned).toBe(0);
      expect(mediaService.getById(secretImg.id)?.isBlurred).toBe(true);

      // Even non-truncated pruneMissing protects isBlurred rows from silent deletion
      const emptySync = await createMediaService(db, {
        listRemote: async () => ({ files: [], truncated: false }),
      }).syncFromImagebed({
        folder: "folio",
        pruneMissing: true,
      });
      expect(emptySync.pruned).toBe(0);
      expect(mediaService.getById(secretImg.id)?.isBlurred).toBe(true);

      // 4. Filter by blurred and search query
      expect(
        mediaService.list({ page: 1, size: 10, blurred: "blurred", q: "secret" }).total,
      ).toBe(1);

      // 5. Toggle blur off & verify sharp blurred preview generation
      const unblurred = mediaService.update(secretImg.id, { isBlurred: false });
      expect(unblurred.isBlurred).toBe(false);
      expect(createSiteMediaRewriter(db).rewrite("/m/folio/secret.png")).toBe(
        "/m/folio/secret.png",
      );

      const batchBlur = await mediaService.batch({
        ids: [secretImg.id],
        action: "blur",
      });
      expect(batchBlur.affected).toBe(1);
      expect(mediaService.getById(secretImg.id)?.isBlurred).toBe(true);

      const samplePng = await sharp({
        create: {
          width: 400,
          height: 300,
          channels: 4,
          background: { r: 180, g: 60, b: 40, alpha: 1 },
        },
      })
        .png()
        .toBuffer();
      const blurredWebp = await generateBlurredPreview(samplePng);
      const blurredMeta = await sharp(blurredWebp).metadata();
      expect(blurredMeta.format).toBe("webp");
      expect(blurredMeta.width).toBeLessThanOrEqual(320);
    } finally {
      sqlite.close();
    }
  });

  it("matches exact /api/media/file/:id boundaries and detects bookmark & music references", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const mediaService = createMediaService(db);

      const m1 = db
        .insert(media)
        .values({
          id: 1,
          storage: "imagebed",
          remotePath: "folio/one.png",
          url: "/m/folio/one.png",
          mime: "image/png",
          sizeBytes: 100,
        })
        .returning()
        .get();
      const m10 = db
        .insert(media)
        .values({
          id: 10,
          storage: "imagebed",
          remotePath: "folio/ten.png",
          url: "/m/folio/ten.png",
          mime: "image/png",
          sizeBytes: 100,
        })
        .returning()
        .get();
      const mBookmark = db
        .insert(media)
        .values({
          id: 11,
          storage: "imagebed",
          remotePath: "folio/bm-icon.png",
          url: "/m/folio/bm-icon.png",
          mime: "image/png",
          sizeBytes: 100,
        })
        .returning()
        .get();
      const mMusic = db
        .insert(media)
        .values({
          id: 12,
          storage: "imagebed",
          remotePath: "folio/playlist-cover.jpg",
          url: "/m/folio/playlist-cover.jpg",
          mime: "image/jpeg",
          sizeBytes: 100,
        })
        .returning()
        .get();
      const mBook = db
        .insert(media)
        .values({
          id: 13,
          storage: "imagebed",
          remotePath: "folio/book-cover.jpg",
          url: "/m/folio/book-cover.jpg",
          mime: "image/jpeg",
          sizeBytes: 100,
        })
        .returning()
        .get();
      const mSeries = db
        .insert(media)
        .values({
          id: 14,
          storage: "imagebed",
          remotePath: "folio/series-cover.jpg",
          url: "/m/folio/series-cover.jpg",
          mime: "image/jpeg",
          sizeBytes: 100,
        })
        .returning()
        .get();
      const mAvatar = db
        .insert(media)
        .values({
          id: 15,
          storage: "imagebed",
          remotePath: "folio/admin-avatar.png",
          url: "/m/folio/admin-avatar.png",
          mime: "image/png",
          sizeBytes: 100,
        })
        .returning()
        .get();
      const mDraft = db
        .insert(media)
        .values({
          id: 16,
          storage: "imagebed",
          remotePath: "folio/draft-only.png",
          url: "/m/folio/draft-only.png",
          mime: "image/png",
          sizeBytes: 100,
        })
        .returning()
        .get();

      // Post references /api/media/file/10 — must NOT falsely mark media id=1 as referenced!
      const pRow = db
        .insert(post)
        .values({
          kind: "post",
          title: "边界测试",
          slug: "boundary-test",
          content: "图：![ten](/api/media/file/10?variant=blur)",
          status: "published",
        })
        .returning()
        .get();

      db.insert(postDraft)
        .values({
          postId: pRow.id,
          snapshotJson: {
            kind: "post",
            maturity: null,
            title: "边界测试草稿",
            slug: "boundary-test",
            summary: "",
            content: "draft ![img](/m/folio/draft-only.png)",
            cover: "",
            categoryId: null,
            tags: [],
            status: "published",
            isPinned: false,
            publishedAt: null,
            scheduledAt: null,
          },
        })
        .run();

      db.insert(book)
        .values({
          title: "测试书籍",
          cover: "/m/folio/book-cover.jpg",
        })
        .run();

      db.insert(series)
        .values({
          title: "测试专栏",
          slug: "test-series",
          cover: "/m/folio/series-cover.jpg",
        })
        .run();

      db.insert(user)
        .values({
          username: "admin-ref-test",
          passwordHash: "hash",
          avatar: "/m/folio/admin-avatar.png",
        })
        .run();

      db.insert(bookmark)
        .values({
          title: "工具站点",
          url: "https://tool.example.com",
          icon: "/m/folio/bm-icon.png",
        })
        .run();

      db.insert(musicPlaylist)
        .values({
          slug: "study",
          title: "书房歌单",
          sourceMode: "tracks",
          cover: "/m/folio/playlist-cover.jpg",
        })
        .run();

      const orphans = mediaService.listOrphans();
      expect(orphans.map((item) => item.id)).toEqual([m1.id]);
      expect(orphans.some((item) => item.id === m10.id)).toBe(false);
      expect(orphans.some((item) => item.id === mBookmark.id)).toBe(false);
      expect(orphans.some((item) => item.id === mMusic.id)).toBe(false);
      expect(orphans.some((item) => item.id === mBook.id)).toBe(false);
      expect(orphans.some((item) => item.id === mSeries.id)).toBe(false);
      expect(orphans.some((item) => item.id === mAvatar.id)).toBe(false);
      expect(orphans.some((item) => item.id === mDraft.id)).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("flushes already-deleted rows when batch remote delete fails partway and redacts encoded/custom-prefix blurred URLs", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const imagebed = createImagebedService(db);
      imagebed.saveSettings({
        enabled: true,
        baseUrl: "https://img.example.com",
        publicBaseUrl: "/media-cdn",
        authMode: "token",
        apiSecret: "tok-123",
      });

      const [m1, m2] = db
        .insert(media)
        .values([
          {
            storage: "imagebed",
            remotePath: "folio/ok-delete.png",
            url: "/media-cdn/folio/ok-delete.png",
            mime: "image/png",
            isBlurred: false,
          },
          {
            storage: "imagebed",
            remotePath: "folio/encoded%20pic.png",
            url: "/media-cdn/folio/encoded%20pic.png",
            mime: "image/png",
            isBlurred: true,
          },
        ])
        .returning()
        .all();

      // Custom relative publicBaseUrl & percent-encoded remotePath both redact cleanly
      const redacted = redactBlurredUrlsInText(
        "图：![secret](/media-cdn/folio/encoded%20pic.png)",
        db,
      );
      expect(redacted).toBe(`图：![secret](/api/media/file/${m2!.id}?variant=blur)`);

      // Partial batch remote failure still deletes the succeeded row from SQLite
      const failingService = createMediaService(db, {
        deleteRemote: async (_cfg, remotePath) => {
          if (remotePath === "folio/encoded%20pic.png") {
            throw new Error("remote 502");
          }
          return { deleted: true, alreadyGone: false, status: 200 };
        },
      });
      await expect(
        failingService.batch({
          ids: [m1!.id, m2!.id],
          action: "delete",
          deleteRemote: true,
          force: true,
        }),
      ).rejects.toThrow("remote 502");

      expect(failingService.getById(m1!.id)).toBeNull();
      expect(failingService.getById(m2!.id)).not.toBeNull();
    } finally {
      sqlite.close();
    }
  });
});
