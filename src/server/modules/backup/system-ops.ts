import "server-only";
import fs from "node:fs";
import path from "node:path";
import { asc, desc, eq } from "drizzle-orm";
import {
  getDbCache,
  resolveSqliteFromDb,
} from "@/server/cache/runtime-cache";
import { getDb, type AppDatabase } from "@/server/db/client";
import {
  album,
  book,
  bookmark,
  category,
  externalLink,
  friendLink,
  memo,
  musicPlaylist,
  musicTrack,
  photo,
  post,
  postTag,
  project,
  redirectRule,
  series,
  siteSetting,
  tag,
} from "@/server/db/schema";
import { env, getPublicSiteUrl } from "@/server/env";
import { errors } from "@/server/http/errors";
import { createAnimeService } from "@/server/modules/anime/service";
import { getLastDeadLinkReport } from "@/server/modules/bookmarks/dead-links";
import { createFriendsService } from "@/server/modules/friends/service";
import { createGamesService } from "@/server/modules/games/service";
import { serializeMarkdownWithFrontmatter } from "@/server/modules/portability/frontmatter";
import {
  createTarGzBuffer,
  type TarEntry,
} from "@/server/modules/portability/tar";
import {
  reconcileDatabase,
  type ReconcileSummary,
} from "@/server/storage/reconcile-core";
import { parseMemoTags } from "@/server/storage/memo-tags";
import type {
  OnlineReconcileResult,
  ReadableArchiveCounts,
  ReadableArchiveFormat,
  ReadableArchiveResult,
  StoredReconcileRecord,
  SystemHealthOverview,
} from "./contracts";
import { createBackupService } from "./service";

const LAST_RECONCILE_KEY = "private.ops.lastReconcile";
const WAL_WARN_BYTES = 32 * 1024 * 1024;
const LOCAL_BACKUP_FILE_RE = /^folio-.+\.db(?:\.gz)?(?:\.enc)?$/;
const SENSITIVE_KEY_RE =
  /(secret|token|password|cookie|privatekey|encryptkey|apikey|accesskey|passhash|passwordhash)/i;

function statFileBytes(filePath: string): number | null {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return null;
  }
}

function scanLocalBackups(backupDir: string): {
  count: number;
  latestFile: string | null;
  latestAt: string | null;
  latestBytes: number | null;
} {
  try {
    if (!fs.existsSync(backupDir)) {
      return { count: 0, latestFile: null, latestAt: null, latestBytes: null };
    }
    const entries = fs
      .readdirSync(backupDir)
      .filter((name) => LOCAL_BACKUP_FILE_RE.test(name))
      .map((name) => {
        const full = path.join(backupDir, name);
        const st = fs.statSync(full);
        return {
          name,
          mtimeMs: st.mtimeMs,
          bytes: st.size,
        };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    const latest = entries[0];
    return {
      count: entries.length,
      latestFile: latest?.name ?? null,
      latestAt: latest ? new Date(latest.mtimeMs).toISOString() : null,
      latestBytes: latest?.bytes ?? null,
    };
  } catch {
    return { count: 0, latestFile: null, latestAt: null, latestBytes: null };
  }
}

function readLastReconcile(db: AppDatabase): StoredReconcileRecord | null {
  const row = db
    .select()
    .from(siteSetting)
    .where(eq(siteSetting.key, LAST_RECONCILE_KEY))
    .get();
  if (!row) return null;
  const raw =
    typeof row.valueJson === "string"
      ? (() => {
          try {
            return JSON.parse(row.valueJson) as unknown;
          } catch {
            return null;
          }
        })()
      : row.valueJson;
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.ranAt !== "string" ||
    typeof obj.elapsedMs !== "number" ||
    !obj.summary ||
    typeof obj.summary !== "object"
  ) {
    return null;
  }
  return {
    ranAt: obj.ranAt,
    elapsedMs: obj.elapsedMs,
    summary: obj.summary as ReconcileSummary,
  };
}

function sanitizeJsonValue(value: unknown, depth = 0): unknown {
  if (depth > 10 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(key)) continue;
      out[key] = sanitizeJsonValue(val, depth + 1);
    }
    return out;
  }
  return value;
}

export function getSystemHealthOverview(
  db: AppDatabase = getDb(),
  options?: { dbPath?: string; backupDir?: string },
): SystemHealthOverview {
  const sqlite = resolveSqliteFromDb(db);
  const rawName = options?.dbPath ?? sqlite?.name ?? env.DATABASE_PATH;
  const isMemory = !rawName || rawName === ":memory:";
  const resolvedPath = isMemory
    ? ":memory:"
    : path.resolve(/*turbopackIgnore: true*/ rawName);

  const dbBytes = isMemory ? null : statFileBytes(resolvedPath);
  const walBytes = isMemory
    ? null
    : (statFileBytes(`${resolvedPath}-wal`) ?? 0);
  const shmBytes = isMemory
    ? null
    : (statFileBytes(`${resolvedPath}-shm`) ?? 0);
  const totalBytes =
    dbBytes !== null ? dbBytes + (walBytes ?? 0) + (shmBytes ?? 0) : null;

  let journalMode = "unknown";
  let pageSize = 0;
  let pageCount = 0;
  let freelistCount = 0;
  let latestMigration: string | null = null;

  if (sqlite && sqlite.open) {
    try {
      journalMode = String(
        sqlite.pragma("journal_mode", { simple: true }) ?? "unknown",
      );
      pageSize = Number(sqlite.pragma("page_size", { simple: true }) ?? 0);
      pageCount = Number(sqlite.pragma("page_count", { simple: true }) ?? 0);
      freelistCount = Number(
        sqlite.pragma("freelist_count", { simple: true }) ?? 0,
      );
      const migRow = sqlite
        .prepare(
          'SELECT "filename" FROM "__migrations" ORDER BY "applied_at" DESC, "filename" DESC LIMIT 1',
        )
        .get() as { filename?: string } | undefined;
      latestMigration = migRow?.filename ?? null;
    } catch {
      // Keep defaults if introspection fails
    }
  }

  const backupSettings = createBackupService(db).getSettings();
  const backupDir = path.resolve(
    /*turbopackIgnore: true*/
    options?.backupDir ?? process.env.BACKUP_DIR?.trim() ?? "./backups",
  );
  const localBackups = scanLocalBackups(backupDir);

  const allFriends = createFriendsService(db).listAdmin();
  const pendingApplications = allFriends.filter(
    (f) => f.status === "pending",
  ).length;
  const approvedVisibleFriends = allFriends.filter(
    (f) => f.status === "approved" && f.isVisible,
  );
  const rssSubscribedFriends = approvedVisibleFriends.filter(
    (f) => f.rssUrl.trim().length > 0,
  );
  const rssErrors = rssSubscribedFriends.filter(
    (f) => f.rssLastError.trim().length > 0,
  );
  const checkFailed = approvedVisibleFriends.filter(
    (f) => f.lastCheckOk === false,
  );
  let friendsLastSyncedAt: string | null = null;
  for (const f of rssSubscribedFriends) {
    if (
      f.rssLastSyncedAt &&
      (!friendsLastSyncedAt || f.rssLastSyncedAt > friendsLastSyncedAt)
    ) {
      friendsLastSyncedAt = f.rssLastSyncedAt;
    }
  }
  const friendErrorItems: Array<{ id: number; name: string; error: string }> =
    [];
  for (const f of rssErrors) {
    friendErrorItems.push({
      id: f.id,
      name: f.name,
      error: `RSS: ${f.rssLastError}`,
    });
  }
  for (const f of checkFailed) {
    if (!friendErrorItems.some((item) => item.id === f.id)) {
      friendErrorItems.push({
        id: f.id,
        name: f.name,
        error: f.lastCheckError || `HTTP ${f.lastStatusCode ?? "异常"}`,
      });
    }
  }

  const animeOverview = createAnimeService(db).getAdminOverview();
  const gamesOverview = createGamesService(db).getAdminOverview();
  const deadLinkReport = getLastDeadLinkReport(db);
  const lastReconcile = readLastReconcile(db);

  const anomalies: string[] = [];
  if (env.SITE_READ_ONLY) {
    anomalies.push("当前处于只读维护模式（SITE_READ_ONLY=1），写入接口已暂停");
  }
  if (walBytes !== null && walBytes >= WAL_WARN_BYTES) {
    anomalies.push(
      `SQLite WAL 日志偏大（${(walBytes / (1024 * 1024)).toFixed(1)} MB），建议执行在线对账整理`,
    );
  }
  if (backupSettings.enabled && backupSettings.lastSyncError) {
    anomalies.push(`R2 异地备份最近失败：${backupSettings.lastSyncError}`);
  }
  if (!backupSettings.enabled && localBackups.count === 0) {
    anomalies.push("尚未配置 R2 异地备份，且本地 backups 目录暂无快照");
  }
  if (rssErrors.length > 0) {
    anomalies.push(`${rssErrors.length} 个友链 RSS 抓取失败`);
  }
  if (checkFailed.length > 0) {
    anomalies.push(`${checkFailed.length} 个友链最近测活不可达`);
  }
  if (pendingApplications > 0) {
    anomalies.push(`${pendingApplications} 条友链自助申请待审核`);
  }
  if (
    animeOverview.config.enabled &&
    Boolean(animeOverview.resolvedUsername) &&
    animeOverview.syncMeta.status === "error"
  ) {
    anomalies.push(
      `Bangumi 番剧同步异常：${animeOverview.syncMeta.lastError || "请检查配置"}`,
    );
  }
  if (
    gamesOverview.config.steamEnabled &&
    Boolean(gamesOverview.effectiveTarget) &&
    gamesOverview.snapshotMeta.status === "error"
  ) {
    anomalies.push(
      `Steam 游戏同步异常：${gamesOverview.snapshotMeta.lastError || "请检查配置"}`,
    );
  }
  if (deadLinkReport && deadLinkReport.brokenCount > 0) {
    anomalies.push(
      `上次外链巡检发现 ${deadLinkReport.brokenCount} 条失效或异常链接`,
    );
  }

  return {
    checkedAt: new Date().toISOString(),
    healthy: anomalies.length === 0,
    anomalies,
    database: {
      name: isMemory ? ":memory:" : path.basename(resolvedPath),
      isMemory,
      dbBytes,
      walBytes,
      shmBytes,
      totalBytes,
      journalMode,
      pageSize,
      pageCount,
      freelistCount,
      latestMigration,
      readOnlyMode: Boolean(env.SITE_READ_ONLY),
    },
    backups: {
      r2Enabled: backupSettings.enabled,
      r2Source: backupSettings.source,
      r2Bucket: backupSettings.bucket,
      r2LastSyncedAt: backupSettings.lastSyncedAt,
      r2LastSyncBytes: backupSettings.lastSyncBytes,
      r2LastSyncError: backupSettings.lastSyncError,
      localBackupCount: localBackups.count,
      localLatestFile: localBackups.latestFile,
      localLatestAt: localBackups.latestAt,
      localLatestBytes: localBackups.latestBytes,
    },
    syncs: {
      friends: {
        total: allFriends.length,
        pendingApplications,
        rssSubscribed: rssSubscribedFriends.length,
        rssErrorCount: rssErrors.length,
        checkFailedCount: checkFailed.length,
        lastSyncedAt: friendsLastSyncedAt,
        errors: friendErrorItems.slice(0, 6),
      },
      anime: {
        enabled: animeOverview.config.enabled,
        configured: Boolean(animeOverview.resolvedUsername),
        status: animeOverview.syncMeta.status,
        syncedAt: animeOverview.syncMeta.syncedAt,
        lastError: animeOverview.syncMeta.lastError,
        itemCount: animeOverview.items.length,
      },
      games: {
        enabled: gamesOverview.config.steamEnabled,
        configured: Boolean(gamesOverview.effectiveTarget),
        status: gamesOverview.snapshotMeta.status,
        syncedAt: gamesOverview.snapshotMeta.syncedAt,
        lastError: gamesOverview.snapshotMeta.lastError,
        totalGames: gamesOverview.snapshotMeta.totalGames,
      },
      deadLinks: {
        lastCheckedAt: deadLinkReport?.checkedAt ?? null,
        totalScanned: deadLinkReport?.totalScanned ?? 0,
        brokenCount: deadLinkReport?.brokenCount ?? 0,
      },
    },
    lastReconcile,
  };
}

export function runOnlineReconcile(
  db: AppDatabase = getDb(),
): OnlineReconcileResult {
  const sqlite = resolveSqliteFromDb(db);
  if (!sqlite || !sqlite.open) {
    throw errors.internal("无法获取底层 SQLite 连接，在线对账中止");
  }

  const startedAt = Date.now();
  const summary = reconcileDatabase(sqlite, { siteUrl: getPublicSiteUrl() });
  try {
    sqlite.pragma("wal_checkpoint(PASSIVE)");
  } catch {
    // Ignore passive checkpoint errors on in-memory or busy databases
  }
  const elapsedMs = Math.max(1, Date.now() - startedAt);
  const ranAt = new Date().toISOString();

  const record: StoredReconcileRecord = { ranAt, elapsedMs, summary };
  const now = new Date();
  db.insert(siteSetting)
    .values({ key: LAST_RECONCILE_KEY, valueJson: record, updatedAt: now })
    .onConflictDoUpdate({
      target: siteSetting.key,
      set: { valueJson: record, updatedAt: now },
    })
    .run();

  getDbCache(db).invalidateAll();
  return record;
}

function buildReadableArchivePayload(db: AppDatabase) {
  // Public settings ONLY — strictly strip all private.* keys and sensitive fields
  const publicSettings: Record<string, unknown> = {};
  const settingRows = db
    .select()
    .from(siteSetting)
    .orderBy(asc(siteSetting.key))
    .all();
  for (const row of settingRows) {
    if (
      row.key.toLowerCase().startsWith("private.") ||
      SENSITIVE_KEY_RE.test(row.key)
    ) {
      continue;
    }
    publicSettings[row.key] = sanitizeJsonValue(row.valueJson);
  }

  const categories = db
    .select()
    .from(category)
    .orderBy(asc(category.sortOrder), asc(category.id))
    .all()
    .map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      sortOrder: c.sortOrder,
      postCount: c.postCount,
    }));
  const categoryNameById = new Map(categories.map((c) => [c.id, c.name]));

  const tags = db
    .select()
    .from(tag)
    .orderBy(asc(tag.name))
    .all()
    .map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      postCount: t.postCount,
    }));

  const seriesRows = db
    .select()
    .from(series)
    .orderBy(asc(series.sortOrder), asc(series.id))
    .all()
    .map((s) => ({
      id: s.id,
      title: s.title,
      slug: s.slug,
      description: s.description,
      cover: s.cover,
      sortOrder: s.sortOrder,
      isVisible: s.isVisible,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    }));
  const seriesSlugById = new Map(seriesRows.map((s) => [s.id, s.slug]));

  const tagRows = db
    .select({ postId: postTag.postId, tagName: tag.name })
    .from(postTag)
    .innerJoin(tag, eq(tag.id, postTag.tagId))
    .all();
  const tagsByPost = new Map<number, string[]>();
  for (const tr of tagRows) {
    const arr = tagsByPost.get(tr.postId) ?? [];
    arr.push(tr.tagName);
    tagsByPost.set(tr.postId, arr);
  }

  // Posts/Notes/Pages — explicitly omit accessPasswordHash
  const posts = db
    .select()
    .from(post)
    .orderBy(desc(post.publishedAt), desc(post.createdAt))
    .all()
    .map((p) => ({
      id: p.id,
      kind: p.kind,
      title: p.title,
      slug: p.slug,
      summary: p.summary,
      content: p.content,
      status: p.status,
      maturity: p.maturity,
      visibility: p.visibility,
      accessHint: p.accessHint,
      category: p.categoryId ? (categoryNameById.get(p.categoryId) ?? null) : null,
      series: p.seriesId ? (seriesSlugById.get(p.seriesId) ?? null) : null,
      seriesOrder: p.seriesOrder,
      tags: tagsByPost.get(p.id) ?? [],
      cover: p.cover,
      isPinned: p.isPinned,
      wordCount: p.wordCount,
      readingTime: p.readingTime,
      publishedAt: p.publishedAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));

  // Memos — explicitly omit accessPasswordHash
  const memos = db
    .select()
    .from(memo)
    .orderBy(desc(memo.createdAt))
    .all()
    .map((m) => ({
      id: m.id,
      content: m.content,
      images: m.imagesJson ?? [],
      tags: m.tags,
      mood: m.mood,
      isPinned: m.isPinned,
      isPublic: m.isPublic,
      visibility: m.visibility,
      accessHint: m.accessHint,
      likes: m.likes,
      commentCount: m.commentCount,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    }));

  const books = db
    .select()
    .from(book)
    .orderBy(desc(book.isPinned), asc(book.sortOrder), desc(book.updatedAt))
    .all()
    .map((b) => ({
      id: b.id,
      title: b.title,
      author: b.author,
      isbn: b.isbn,
      cover: b.cover,
      status: b.status,
      rating: b.rating,
      progress: b.progress,
      category: b.category,
      review: b.review,
      quote: b.quote,
      noteSlug: b.noteSlug,
      externalUrl: b.externalUrl,
      startedAt: b.startedAt,
      finishedAt: b.finishedAt,
      isPinned: b.isPinned,
      isVisible: b.isVisible,
      sortOrder: b.sortOrder,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    }));

  const bookmarks = db
    .select()
    .from(bookmark)
    .orderBy(asc(bookmark.category), asc(bookmark.sortOrder), asc(bookmark.id))
    .all()
    .map((b) => ({
      id: b.id,
      title: b.title,
      url: b.url,
      description: b.description,
      category: b.category,
      icon: b.icon,
      tags: b.tags,
      isFeatured: b.isFeatured,
      sortOrder: b.sortOrder,
      isVisible: b.isVisible,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    }));

  // Albums & Photos — explicitly omit accessPasswordHash
  const allPhotos = db
    .select()
    .from(photo)
    .orderBy(asc(photo.sortOrder), asc(photo.id))
    .all();
  const photosByAlbum = new Map<number, typeof allPhotos>();
  for (const ph of allPhotos) {
    const arr = photosByAlbum.get(ph.albumId) ?? [];
    arr.push(ph);
    photosByAlbum.set(ph.albumId, arr);
  }
  const albums = db
    .select()
    .from(album)
    .orderBy(asc(album.sortOrder), asc(album.id))
    .all()
    .map((a) => ({
      id: a.id,
      title: a.title,
      slug: a.slug,
      description: a.description,
      cover: a.cover,
      sortOrder: a.sortOrder,
      isPublic: a.isPublic,
      visibility: a.visibility,
      accessHint: a.accessHint,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
      photos: (photosByAlbum.get(a.id) ?? []).map((ph) => ({
        id: ph.id,
        title: ph.title,
        caption: ph.caption,
        url: ph.url,
        width: ph.width,
        height: ph.height,
        location: ph.location,
        camera: ph.camera,
        takenAt: ph.takenAt,
        sortOrder: ph.sortOrder,
        createdAt: ph.createdAt.toISOString(),
      })),
    }));

  const projects = db
    .select()
    .from(project)
    .orderBy(asc(project.sortOrder), asc(project.id))
    .all()
    .map((pr) => ({
      id: pr.id,
      title: pr.title,
      slug: pr.slug,
      tagline: pr.tagline,
      description: pr.description,
      cover: pr.cover,
      repoUrl: pr.repoUrl,
      demoUrl: pr.demoUrl,
      techStack: pr.techStack,
      status: pr.status,
      period: pr.period,
      isFeatured: pr.isFeatured,
      sortOrder: pr.sortOrder,
      isVisible: pr.isVisible,
      createdAt: pr.createdAt.toISOString(),
      updatedAt: pr.updatedAt.toISOString(),
    }));

  // Friends — explicitly omit applicantEmail PII
  const friends = db
    .select()
    .from(friendLink)
    .orderBy(asc(friendLink.sortOrder), asc(friendLink.id))
    .all()
    .map((f) => ({
      id: f.id,
      name: f.name,
      url: f.url,
      avatar: f.avatar,
      description: f.description,
      category: f.category,
      rssUrl: f.rssUrl,
      sortOrder: f.sortOrder,
      isVisible: f.isVisible,
      status: f.status,
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
    }));

  const externalLinks = db
    .select()
    .from(externalLink)
    .orderBy(asc(externalLink.sortOrder), asc(externalLink.id))
    .all()
    .map((l) => ({
      id: l.id,
      title: l.title,
      url: l.url,
      description: l.description,
      icon: l.icon,
      groupName: l.groupName,
      openInNewTab: l.openInNewTab,
      sortOrder: l.sortOrder,
      isVisible: l.isVisible,
      createdAt: l.createdAt.toISOString(),
      updatedAt: l.updatedAt.toISOString(),
    }));

  const allTracks = db
    .select()
    .from(musicTrack)
    .orderBy(asc(musicTrack.sortOrder), asc(musicTrack.id))
    .all();
  const tracksByPlaylist = new Map<number | null, typeof allTracks>();
  for (const t of allTracks) {
    const key = t.playlistId ?? null;
    const arr = tracksByPlaylist.get(key) ?? [];
    arr.push(t);
    tracksByPlaylist.set(key, arr);
  }
  const mapTrack = (t: (typeof allTracks)[number]) => ({
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    cover: t.cover,
    audioUrl: t.audioUrl,
    durationSeconds: t.durationSeconds,
    isVisible: t.isVisible,
  });

  const musicPlaylists = db
    .select()
    .from(musicPlaylist)
    .orderBy(asc(musicPlaylist.sortOrder), asc(musicPlaylist.id))
    .all()
    .map((pl) => ({
      id: pl.id,
      title: pl.title,
      slug: pl.slug,
      description: pl.description,
      cover: pl.cover,
      sourceMode: pl.sourceMode,
      neteasePlaylistId: pl.neteasePlaylistId,
      sortOrder: pl.sortOrder,
      isVisible: pl.isVisible,
      tracks: (tracksByPlaylist.get(pl.id) ?? []).map(mapTrack),
    }));

  const unassignedTracks = (tracksByPlaylist.get(null) ?? []).map(mapTrack);
  if (unassignedTracks.length > 0) {
    musicPlaylists.push({
      id: 0,
      title: "未归类曲目",
      slug: "unassigned",
      description: "未绑定歌单的独立曲目",
      cover: "",
      sourceMode: "tracks",
      neteasePlaylistId: "",
      sortOrder: 99999,
      isVisible: false,
      tracks: unassignedTracks,
    });
  }

  const redirects = db
    .select()
    .from(redirectRule)
    .orderBy(asc(redirectRule.sourcePath))
    .all()
    .map((r) => ({
      id: r.id,
      sourcePath: r.sourcePath,
      targetUrl: r.targetUrl,
      statusCode: r.statusCode,
      isEnabled: r.isEnabled,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

  const counts: ReadableArchiveCounts = {
    posts: posts.filter((p) => p.kind === "post").length,
    notes: posts.filter((p) => p.kind === "note").length,
    pages: posts.filter((p) => p.kind === "page").length,
    memos: memos.length,
    books: books.length,
    bookmarks: bookmarks.length,
    albums: albums.length,
    photos: allPhotos.length,
    projects: projects.length,
    friends: friends.length,
    externalLinks: externalLinks.length,
    musicPlaylists: musicPlaylists.length,
    redirects: redirects.length,
  };

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    notice:
      "本归档为人类可读的脱敏全站内容导出，不包含任何密码哈希、图床/R2/邮件/Bot/OAuth 密钥、私有配置或访客/订阅者隐私数据。",
    counts,
    settings: publicSettings,
    taxonomy: { categories, tags },
    series: seriesRows,
    posts,
    memos,
    books,
    bookmarks,
    albums,
    projects,
    friends,
    externalLinks,
    musicPlaylists,
    redirects,
  };
}

export function exportReadableSiteArchive(
  db: AppDatabase = getDb(),
  format: ReadableArchiveFormat = "json",
): ReadableArchiveResult {
  const payload = buildReadableArchivePayload(db);
  const stamp = new Date().toISOString().slice(0, 10);

  if (format === "json") {
    const buffer = Buffer.from(JSON.stringify(payload, null, 2), "utf8");
    return {
      format: "json",
      filename: `folio-archive-${stamp}.json`,
      contentType: "application/json; charset=utf-8",
      buffer,
      counts: payload.counts,
    };
  }

  const now = new Date();
  const entries: TarEntry[] = [];

  const readmeLines = [
    "# Folio 全站内容归档",
    "",
    `- 导出时间：${payload.exportedAt}`,
    `- 格式说明：人类可读 Markdown + 脱敏 JSON 配置（不含任何密钥、密码哈希或隐私数据）`,
    "",
    "## 内容统计",
    "",
    `- 长文：${payload.counts.posts}`,
    `- 笔记：${payload.counts.notes}`,
    `- 独立页：${payload.counts.pages}`,
    `- 碎碎念：${payload.counts.memos}`,
    `- 书单：${payload.counts.books}`,
    `- 书签：${payload.counts.bookmarks}`,
    `- 相册 / 照片：${payload.counts.albums} / ${payload.counts.photos}`,
    `- 项目：${payload.counts.projects}`,
    `- 友链：${payload.counts.friends}`,
    `- 外链：${payload.counts.externalLinks}`,
    `- 歌单：${payload.counts.musicPlaylists}`,
    `- 重定向规则：${payload.counts.redirects}`,
    "",
  ];
  entries.push({
    name: "folio-archive/README.md",
    content: Buffer.from(readmeLines.join("\n"), "utf8"),
    mtime: now,
  });

  for (const item of payload.posts) {
    const folder =
      item.kind === "note" ? "notes" : item.kind === "page" ? "pages" : "posts";
    const md = serializeMarkdownWithFrontmatter(
      {
        title: item.title,
        slug: item.slug,
        kind: item.kind,
        status: item.status,
        maturity: item.maturity,
        summary: item.summary || undefined,
        category: item.category ?? undefined,
        series: item.series ?? undefined,
        seriesOrder:
          item.series && item.seriesOrder !== 0 ? item.seriesOrder : undefined,
        visibility: item.visibility !== "public" ? item.visibility : undefined,
        accessHint: item.accessHint || undefined,
        tags: item.tags,
        cover: item.cover || undefined,
        isPinned: item.isPinned,
        publishedAt: item.publishedAt,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      },
      item.content,
    );
    entries.push({
      name: `folio-archive/${folder}/${item.slug}.md`,
      content: Buffer.from(md, "utf8"),
      mtime: new Date(item.updatedAt),
    });
  }

  const memosMd = [
    "# 碎碎念归档",
    "",
    ...payload.memos.flatMap((m) => {
      const mergedTags = parseMemoTags(m.tags, m.content).join(", ");
      return [
        `## #${m.id} · ${m.createdAt.slice(0, 16).replace("T", " ")}${m.mood ? ` · ${m.mood}` : ""}${m.visibility !== "public" ? ` (${m.visibility})` : ""}`,
        "",
        m.content,
        mergedTags ? `\n标签：${mergedTags}` : "",
        m.images.length > 0
          ? `\n${m.images.map((u, idx) => `![配图 ${idx + 1}](${u})`).join("\n")}`
          : "",
        "",
        "---",
        "",
      ];
    }),
  ].join("\n");
  entries.push({
    name: "folio-archive/memos.md",
    content: Buffer.from(memosMd, "utf8"),
    mtime: now,
  });

  const booksMd = [
    "# 书单归档",
    "",
    ...payload.books.flatMap((b) => [
      `## ${b.title}${b.author ? ` — ${b.author}` : ""}`,
      "",
      `- 状态：${b.status}${b.rating ? ` · 评分：${b.rating}/5` : ""}${b.progress ? ` · 进度：${b.progress}` : ""}`,
      b.isbn ? `- ISBN：${b.isbn}` : "",
      b.noteSlug ? `- 关联书评：/posts/${b.noteSlug}` : "",
      b.quote ? `\n> ${b.quote}` : "",
      b.review ? `\n${b.review}` : "",
      "",
    ]),
  ]
    .filter((line) => line !== "")
    .join("\n");
  entries.push({
    name: "folio-archive/books.md",
    content: Buffer.from(booksMd + "\n", "utf8"),
    mtime: now,
  });

  const bookmarksByCat = new Map<string, typeof payload.bookmarks>();
  for (const b of payload.bookmarks) {
    const arr = bookmarksByCat.get(b.category) ?? [];
    arr.push(b);
    bookmarksByCat.set(b.category, arr);
  }
  const bookmarksMd = [
    "# 书签归档",
    "",
    ...[...bookmarksByCat.entries()].flatMap(([cat, items]) => [
      `## ${cat}`,
      "",
      ...items.map(
        (b) =>
          `- [${b.title}](${b.url})${b.description ? ` — ${b.description}` : ""}`,
      ),
      "",
    ]),
  ].join("\n");
  entries.push({
    name: "folio-archive/bookmarks.md",
    content: Buffer.from(bookmarksMd, "utf8"),
    mtime: now,
  });

  const albumsMd = [
    "# 相册与照片归档",
    "",
    ...payload.albums.flatMap((a) => [
      `## ${a.title} (\`/photos/${a.slug}\`)`,
      "",
      a.description ? `${a.description}\n` : "",
      ...a.photos.map((ph) => {
        const meta = [ph.camera, ph.location, ph.takenAt]
          .filter(Boolean)
          .join(" · ");
        return `- [${ph.title || ph.caption || `照片 #${ph.id}`}](${ph.url})${meta ? ` (${meta})` : ""}`;
      }),
      "",
    ]),
  ].join("\n");
  entries.push({
    name: "folio-archive/albums.md",
    content: Buffer.from(albumsMd, "utf8"),
    mtime: now,
  });

  const projectsMd = [
    "# 项目归档",
    "",
    ...payload.projects.flatMap((pr) => [
      `## ${pr.title}${pr.period ? ` (${pr.period})` : ""}`,
      "",
      pr.tagline ? `> ${pr.tagline}\n` : "",
      pr.description || "",
      pr.techStack ? `\n技术栈：${pr.techStack}` : "",
      pr.repoUrl ? `- 仓库：${pr.repoUrl}` : "",
      pr.demoUrl ? `- 演示：${pr.demoUrl}` : "",
      "",
    ]),
  ].join("\n");
  entries.push({
    name: "folio-archive/projects.md",
    content: Buffer.from(projectsMd, "utf8"),
    mtime: now,
  });

  const friendsMd = [
    "# 友情链接归档",
    "",
    ...payload.friends.map(
      (f) =>
        `- [${f.name}](${f.url}) [${f.status}]${f.category ? ` (${f.category})` : ""}${f.description ? ` — ${f.description}` : ""}${f.rssUrl ? ` · RSS: ${f.rssUrl}` : ""}`,
    ),
    "",
  ].join("\n");
  entries.push({
    name: "folio-archive/friends.md",
    content: Buffer.from(friendsMd, "utf8"),
    mtime: now,
  });

  const linksRedirectsMd = [
    "# 外链与重定向归档",
    "",
    "## 外部链接",
    "",
    ...payload.externalLinks.map(
      (l) =>
        `- [${l.title}](${l.url})${l.groupName ? ` (${l.groupName})` : ""}${l.description ? ` — ${l.description}` : ""}`,
    ),
    "",
    "## 重定向与短链规则",
    "",
    ...payload.redirects.map(
      (r) =>
        `- \`${r.sourcePath}\` -> \`${r.targetUrl}\` (${r.statusCode}${r.isEnabled ? "" : ", disabled"})${r.note ? ` — ${r.note}` : ""}`,
    ),
    "",
  ].join("\n");
  entries.push({
    name: "folio-archive/links-and-redirects.md",
    content: Buffer.from(linksRedirectsMd, "utf8"),
    mtime: now,
  });

  entries.push({
    name: "folio-archive/settings.json",
    content: Buffer.from(
      JSON.stringify(
        {
          exportedAt: payload.exportedAt,
          settings: payload.settings,
          series: payload.series,
          musicPlaylists: payload.musicPlaylists,
        },
        null,
        2,
      ),
      "utf8",
    ),
    mtime: now,
  });

  return {
    format: "markdown",
    filename: `folio-archive-${stamp}.tar.gz`,
    contentType: "application/gzip",
    buffer: createTarGzBuffer(entries),
    counts: payload.counts,
  };
}
