import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  makeUnlockGrantKey,
  type ContentAccessContext,
} from "@/server/auth/content-unlock";
import { getDbCache, invalidateDbCache } from "@/server/cache/runtime-cache";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import {
  animeItem,
  media,
  oauthAccount,
  post,
  siteSetting,
  user,
} from "@/server/db/schema";
import { env } from "@/server/env";
import {
  resolveR2BackupPlan,
  resolveR2ConfigForRestore,
} from "@/server/storage/r2-config";
import { upsertAdminUser } from "../../../scripts/db-seed-admin";
import { createAnimeService } from "./anime";
import { createBackupService } from "./backup";
import { createCommentsService } from "./comments";
import { createMemosService } from "./memos";
import { createMusicService } from "./music";
import { createOAuthService } from "./oauth";
import { createPostsService, getPublicPostPreview } from "./posts";
import { createReactionsService } from "./reactions";
import { createSearchService } from "./search";
import { createSettingsService } from "./settings";

describe("P1 Batch 1 regressions (#1, #3, #4, #5, #7, #9, #10)", () => {
  it("#1: isolates module-owned site_setting keys, migrates comment.moderation, and rewrites hero qrImage", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const settings = createSettingsService(db);
      const comments = createCommentsService(db);
      const now = new Date();

      // Seed legacy comment.moderation + module-owned configs
      db.insert(siteSetting)
        .values([
          {
            key: "comment.moderation",
            valueJson: {
              requireApproval: true,
              blockedKeywords: ["spam-word"],
            },
            updatedAt: now,
          },
          {
            key: "site.games",
            valueJson: {
              customGames: [{ name: "Secret Game", visible: false }],
            },
            updatedAt: now,
          },
          {
            key: "site.now",
            valueJson: { content: "Secret markdown /m/blurred-now.jpg" },
            updatedAt: now,
          },
          {
            key: "site.anime",
            valueJson: { username: "bgm-user" },
            updatedAt: now,
          },
          {
            key: "music.config",
            valueJson: { mode: "local" },
            updatedAt: now,
          },
          {
            key: "external_links.menu",
            valueJson: { enabled: true },
            updatedAt: now,
          },
        ])
        .run();

      // Seed blurred QR image in media table
      db.insert(media)
        .values({
          storage: "imagebed",
          remotePath: "folio/wechat-qr.png",
          url: "/m/folio/wechat-qr.png",
          mime: "image/png",
          isBlurred: true,
          createdAt: now,
        })
        .run();

      settings.upsertMany({
        settings: {
          "theme.accent": "sepia",
          "site.hero": {
            enabled: true,
            avatar: "/m/folio/wechat-qr.png",
            socials: [
              {
                id: "wechat",
                platform: "wechat",
                label: "微信",
                url: "",
                qrImage: "/m/folio/wechat-qr.png",
                qrNote: "扫码添加",
                enabled: true,
              },
            ],
          },
        },
      });

      const pub = settings.getPublic();
      expect(pub.extra["theme.accent"]).toBe("sepia");
      for (const reserved of [
        "comment.moderation",
        "site.games",
        "site.now",
        "site.anime",
        "music.config",
        "external_links.menu",
      ]) {
        expect(reserved in pub.extra).toBe(false);
        expect(settings.listAll().some((i) => i.key === reserved)).toBe(false);
        expect(() =>
          settings.upsertMany({ settings: { [reserved]: { hacked: true } } }),
        ).toThrow(/系统内部配置键/);
      }

      // Blurred QR image must be rewritten to blurred preview URL, not raw /m/...
      const wechat = pub.hero.socials.find((s) => s.id === "wechat");
      expect(wechat?.qrImage).toContain("variant=blur");
      expect(pub.hero.avatar).toContain("variant=blur");

      // Legacy comment.moderation is still readable, and saving migrates it to private.comment.moderation
      expect(comments.getModerationSettings().requireApproval).toBe(true);
      comments.saveModerationSettings({ requireApproval: false });

      const legacyRow = db
        .select()
        .from(siteSetting)
        .where(eq(siteSetting.key, "comment.moderation"))
        .get();
      const privateRow = db
        .select()
        .from(siteSetting)
        .where(eq(siteSetting.key, "private.comment.moderation"))
        .get();
      expect(legacyRow).toBeUndefined();
      expect(privateRow).toBeDefined();
      expect(comments.getModerationSettings().requireApproval).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("#3: enforces content access checks for password/auth-protected post likes and views", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const reactions = createReactionsService(db);

      const created = posts.create({
        kind: "post",
        maturity: null,
        title: "Locked Essay",
        slug: "locked-essay",
        summary: "Locked summary",
        content: "Locked content body",
        cover: "",
        tags: [],
        status: "published",
        visibility: "password",
        accessPassword: "my-secret-passphrase",
        isPinned: false,
      });

      const emptyCtx: ContentAccessContext = {
        isAdmin: false,
        isVisitorAuthenticated: false,
        unlockGrants: new Set(),
      };

      expect(() =>
        reactions.getPostLikeStatus("locked-essay", "v1"),
      ).toThrow(/加密|解锁/);
      expect(() =>
        reactions.getPostLikeStatus("locked-essay", "v1", emptyCtx),
      ).toThrow(/加密|解锁/);
      expect(() =>
        reactions.likePost("locked-essay", "v1", emptyCtx),
      ).toThrow(/加密|解锁/);
      expect(() =>
        reactions.unlikePost("locked-essay", "v1", emptyCtx),
      ).toThrow(/加密|解锁/);
      expect(() =>
        reactions.recordPostView("locked-essay", "v1", new Date(), emptyCtx),
      ).toThrow(/加密|解锁/);

      const row = db
        .select({ accessPasswordHash: post.accessPasswordHash })
        .from(post)
        .where(eq(post.id, created.id))
        .get();
      const unlockedCtx: ContentAccessContext = {
        isAdmin: false,
        isVisitorAuthenticated: false,
        unlockGrants: new Set([
          makeUnlockGrantKey("post", created.id, row?.accessPasswordHash ?? ""),
        ]),
      };

      expect(
        reactions.recordPostView("locked-essay", "v1", new Date(), unlockedCtx),
      ).toEqual({ views: 1, counted: true });
      expect(reactions.likePost("locked-essay", "v1", unlockedCtx)).toEqual({
        likes: 1,
        liked: true,
      });
      expect(
        reactions.getPostLikeStatus("locked-essay", "v1", unlockedCtx),
      ).toEqual({ likes: 1, liked: true });
      expect(reactions.unlikePost("locked-essay", "v1", unlockedCtx)).toEqual({
        likes: 0,
        liked: false,
      });
    } finally {
      sqlite.close();
    }
  });

  it("#4: invalidates posts:preview and search caches when media blur state changes", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const memos = createMemosService(db);
      const search = createSearchService(sqlite);
      const now = new Date();

      const assetUrl = "/m/folio/sensitivephoto.jpg";
      const insertedMedia = db
        .insert(media)
        .values({
          storage: "imagebed",
          remotePath: "folio/sensitivephoto.jpg",
          url: assetUrl,
          mime: "image/jpeg",
          isBlurred: false,
          createdAt: now,
        })
        .returning()
        .get()!;

      posts.create({
        kind: "post",
        maturity: null,
        title: "Alpha Blur Target",
        slug: "alpha-blur-target",
        summary: `Look at ${assetUrl} in summary`,
        content: `Body with ${assetUrl}`,
        cover: "",
        tags: [],
        status: "published",
        isPinned: false,
      });

      memos.create({
        content: `Memo Alpha Blur Target ${assetUrl}`,
        tags: "",
        mood: "",
        images: [],
        isPublic: true,
        isPinned: false,
      });

      // Warm caches before blur protection is enabled
      const previewBefore = getPublicPostPreview(db, "alpha-blur-target");
      expect(previewBefore?.excerpt).toContain(assetUrl);

      const postSearchBefore = search.search({
        q: "Alpha Blur Target",
        kind: "post",
        limit: 10,
      });
      expect(postSearchBefore.items[0]?.summary).toContain(assetUrl);

      const memoSearchBefore = search.search({
        q: "Alpha Blur Target",
        kind: "memo",
        limit: 10,
      });
      expect(memoSearchBefore.items[0]?.summary).toContain(assetUrl);

      const allSearchBefore = search.search({
        q: "Alpha Blur Target",
        limit: 10,
      });
      expect(allSearchBefore.items.some((i) => i.summary.includes(assetUrl))).toBe(
        true,
      );

      // Enable blur protection and invalidate only the "media" domain
      db.update(media)
        .set({ isBlurred: true })
        .where(eq(media.id, insertedMedia.id))
        .run();
      invalidateDbCache(db, ["media"]);

      const previewAfter = getPublicPostPreview(db, "alpha-blur-target");
      expect(previewAfter?.excerpt).not.toContain(assetUrl);

      const postSearchAfter = search.search({
        q: "Alpha Blur Target",
        kind: "post",
        limit: 10,
      });
      expect(postSearchAfter.items[0]?.summary).not.toContain(assetUrl);

      const memoSearchAfter = search.search({
        q: "Alpha Blur Target",
        kind: "memo",
        limit: 10,
      });
      expect(memoSearchAfter.items[0]?.summary).not.toContain(assetUrl);

      const allSearchAfter = search.search({
        q: "Alpha Blur Target",
        limit: 10,
      });
      expect(
        allSearchAfter.items.some((i) => i.summary.includes(assetUrl)),
      ).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("#5: invalidates games/comments/music/anime caches on service mutations", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const cache = getDbCache(db);
      const now = new Date();

      const admin = db
        .insert(user)
        .values({
          username: "admin",
          passwordHash: "hash",
          displayName: "Admin",
          isAdmin: true,
        })
        .returning()
        .get()!;

      const steamAcc = db
        .insert(oauthAccount)
        .values({
          provider: "steam",
          providerUserId: "76561198000000001",
          username: "steamuser",
          displayName: "Steam User",
          avatar: "",
          profileUrl: "",
          adminUserId: admin.id,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get()!;

      const oauth = createOAuthService(db);
      const gamesVer1 = cache.getVersionTag(["games"]);
      oauth.saveProviderSettings("steam", {
        enabled: true,
        clientId: "",
        clientSecret: "STEAM_API_KEY_1234567890",
        clearClientSecret: false,
        callbackUrl: "",
      });
      const gamesVer2 = cache.getVersionTag(["games"]);
      expect(gamesVer2).not.toBe(gamesVer1);

      const unbound = oauth.unbindAdminAccount(admin.id, steamAcc.id);
      expect(unbound.provider).toBe("steam");
      const gamesVer3 = cache.getVersionTag(["games"]);
      expect(gamesVer3).not.toBe(gamesVer2);

      const comments = createCommentsService(db);
      const commentsVer1 = cache.getVersionTag(["comments"]);
      comments.saveModerationSettings({ requireApproval: true });
      expect(cache.getVersionTag(["comments"])).not.toBe(commentsVer1);

      const music = createMusicService(db);
      const musicVer1 = cache.getVersionTag(["music"]);
      music.saveConfig({
        mode: "tracks",
        neteasePlaylistId: "",
        neteaseSongIds: "",
      });
      const musicVer2 = cache.getVersionTag(["music"]);
      expect(musicVer2).not.toBe(musicVer1);

      music.createTrack({
        title: "Track One",
        artist: "Artist",
        album: "",
        cover: "",
        audioUrl: "https://cdn.example.com/track.mp3",
        durationSeconds: 180,
        sortOrder: 0,
        isVisible: true,
      });
      expect(cache.getVersionTag(["music"])).not.toBe(musicVer2);

      db.insert(animeItem)
        .values({
          subjectId: 1001,
          subjectType: 2,
          status: "doing",
          name: "Test Anime",
          bgmUpdatedAt: now,
          syncedAt: now,
        })
        .run();
      const anime = createAnimeService(db);
      const animeVer1 = cache.getVersionTag(["anime"]);
      anime.updateItemAnnotation(1001, { customNote: "Great show" });
      expect(cache.getVersionTag(["anime"])).not.toBe(animeVer1);
    } finally {
      sqlite.close();
    }
  });

  it("#7: upsertAdminUser increments token_version and clears login lockout on reset", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const created = upsertAdminUser(sqlite, {
        username: "admin",
        passwordHash: "hash-v1",
        displayName: "Owner",
        now: 1000,
      });
      expect(created).toBe("created");

      sqlite
        .prepare(
          'UPDATE "user" SET "token_version" = 3, "failed_login_count" = 5, "locked_until" = ? WHERE "username" = ?',
        )
        .run(Date.now() + 600_000, "admin");

      const updated = upsertAdminUser(sqlite, {
        username: "admin",
        passwordHash: "hash-v2",
        displayName: "Owner Renamed",
        now: 2000,
      });
      expect(updated).toBe("updated");

      const row = sqlite
        .prepare(
          'SELECT "password_hash", "display_name", "token_version", "failed_login_count", "locked_until" FROM "user" WHERE "username" = ?',
        )
        .get("admin") as {
        password_hash: string;
        display_name: string;
        token_version: number;
        failed_login_count: number;
        locked_until: number | null;
      };
      expect(row).toEqual({
        password_hash: "hash-v2",
        display_name: "Owner Renamed",
        token_version: 4,
        failed_login_count: 0,
        locked_until: null,
      });
    } finally {
      sqlite.close();
    }
  });

  it("#9 & #10: CLI R2 resolver reads encrypted private.backup.r2, honors --local-only / disable flags, and falls back to env", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const backup = createBackupService(db);

      // 1) No DB record + R2_BACKUP_ENABLED=0 with env keys set => skip R2
      const disabledEnv = {
        R2_BACKUP_ENABLED: "0",
        R2_ACCOUNT_ID: "acc123",
        R2_BUCKET: "env-bucket",
        R2_ACCESS_KEY_ID: "ENV_AK",
        R2_SECRET_ACCESS_KEY: "ENV_SK",
      };
      expect(
        resolveR2BackupPlan({ db: sqlite, envSource: disabledEnv }),
      ).toEqual({ shouldUpload: false, config: null, source: "none" });

      // 2) No DB record + R2_BACKUP_ENABLED=1 but missing accountId & endpoint => throw
      expect(() =>
        resolveR2BackupPlan({
          db: sqlite,
          envSource: {
            R2_BACKUP_ENABLED: "1",
            R2_BUCKET: "env-bucket",
            R2_ACCESS_KEY_ID: "ENV_AK",
            R2_SECRET_ACCESS_KEY: "ENV_SK",
          },
        }),
      ).toThrow(/R2_ACCOUNT_ID or R2_ENDPOINT/);

      // 3) No DB record + R2_BACKUP_ENABLED=1 with custom R2_ENDPOINT => env upload
      const envPlan = resolveR2BackupPlan({
        db: sqlite,
        envSource: {
          R2_BACKUP_ENABLED: "1",
          R2_ENDPOINT: "https://custom.r2.example.com",
          R2_BUCKET: "env-bucket",
          R2_ACCESS_KEY_ID: "ENV_AK",
          R2_SECRET_ACCESS_KEY: "ENV_SK",
        },
      });
      expect(envPlan.shouldUpload).toBe(true);
      expect(envPlan.source).toBe("env");
      expect(envPlan.config?.endpoint).toBe("https://custom.r2.example.com");

      // 4) Save encrypted R2 settings via real Admin UI BackupService
      backup.updateSettings({
        enabled: true,
        accountId: "adminacc99",
        endpoint: "",
        bucket: "admin-bucket",
        accessKeyId: "ADMIN_AK_VALUE",
        secretAccessKey: "ADMIN_SK_VALUE",
        encryptKey: "ADMIN_ENC_PASS",
        prefix: "prod-backups/",
        retentionDays: 45,
      });

      const dbPlan = resolveR2BackupPlan({
        db: sqlite,
        envSource: { AUTH_SECRET: env.AUTH_SECRET },
      });
      expect(dbPlan.shouldUpload).toBe(true);
      expect(dbPlan.source).toBe("database");
      expect(dbPlan.config).toEqual({
        endpoint: "https://adminacc99.r2.cloudflarestorage.com",
        bucket: "admin-bucket",
        accessKeyId: "ADMIN_AK_VALUE",
        secretAccessKey: "ADMIN_SK_VALUE",
        encryptKey: "ADMIN_ENC_PASS",
        prefix: "prod-backups/",
        retentionDays: 45,
      });

      // 5) --local-only bypasses R2 even when DB & env both enable R2
      expect(
        resolveR2BackupPlan({
          db: sqlite,
          envSource: { AUTH_SECRET: env.AUTH_SECRET, R2_BACKUP_ENABLED: "1" },
          localOnly: true,
          explicitR2: true,
        }),
      ).toEqual({ shouldUpload: false, config: null, source: "none" });

      // 6) Missing/wrong AUTH_SECRET surfaces clear decryption error
      expect(() =>
        resolveR2BackupPlan({
          db: sqlite,
          envSource: { AUTH_SECRET: "too-short" },
        }),
      ).toThrow(/AUTH_SECRET/);

      // 7) Restore helper reads DB config first, and falls back to env if DB doesn't exist
      const restoreDb = resolveR2ConfigForRestore({
        db: sqlite,
        envSource: { AUTH_SECRET: env.AUTH_SECRET },
      });
      expect(restoreDb?.source).toBe("database");
      expect(restoreDb?.config.bucket).toBe("admin-bucket");

      const restoreEnvFallback = resolveR2ConfigForRestore({
        dbPath: "/nonexistent/folio.db",
        envSource: {
          R2_ENDPOINT: "https://dr.r2.example.com",
          R2_BUCKET: "dr-bucket",
          R2_ACCESS_KEY_ID: "DR_AK",
          R2_SECRET_ACCESS_KEY: "DR_SK",
        },
      });
      expect(restoreEnvFallback?.source).toBe("env");
      expect(restoreEnvFallback?.config.bucket).toBe("dr-bucket");

      // 8) Disabling R2 in Admin UI stops auto upload, while explicit --r2 still uses DB config
      backup.updateSettings({
        enabled: false,
        accountId: "adminacc99",
        endpoint: "",
        bucket: "admin-bucket",
        prefix: "prod-backups/",
        retentionDays: 45,
      });
      expect(
        resolveR2BackupPlan({
          db: sqlite,
          envSource: { AUTH_SECRET: env.AUTH_SECRET, R2_BACKUP_ENABLED: "1" },
        }),
      ).toEqual({ shouldUpload: false, config: null, source: "none" });

      const explicitOverride = resolveR2BackupPlan({
        db: sqlite,
        envSource: { AUTH_SECRET: env.AUTH_SECRET },
        explicitR2: true,
      });
      expect(explicitOverride.shouldUpload).toBe(true);
      expect(explicitOverride.source).toBe("database");
    } finally {
      sqlite.close();
    }
  });
});
