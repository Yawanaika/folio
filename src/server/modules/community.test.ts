import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createAlbumsService } from "./albums";
import { createBookmarkInput, createBookmarksService } from "./bookmarks";
import { createCommentInput, createCommentsService } from "./comments";
import { createMemoInput, createMemosService } from "./memos";
import { createMusicService } from "./music";
import { createNowService } from "./now";
import { createPostsService } from "./posts";
import { createReactionsService } from "./reactions";
import { createSearchService } from "./search";

describe("bookmarks, multi-playlist music, memos, now, and comments modules", () => {
  it("manages categorized bookmarks and exposes public ones in global FTS5 & LIKE search", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const bookmarks = createBookmarksService(db);
      const posts = createPostsService(db);
      const search = createSearchService(sqlite);

      posts.create({
        kind: "post",
        maturity: null,
        title: "SQLite 索引调优指南",
        slug: "sqlite-indexing-guide",
        summary: "本地数据库调优笔记",
        content: "深入介绍 SQLite FTS5 全文搜索。",
        cover: "",
        tags: [],
        status: "published",
        isPinned: false,
      });

      const b1 = bookmarks.create(
        createBookmarkInput.parse({
          title: "SQLite 官方文档",
          url: "https://www.sqlite.org/fts5.html",
          description: "SQLite FTS5 全文检索参考手册",
          category: "技术文档",
          tags: "SQLite, 数据库",
          isFeatured: true,
          isVisible: true,
        }),
      );
      bookmarks.create(
        createBookmarkInput.parse({
          title: "隐藏的 SQLite 草稿书签",
          url: "https://hidden.example.com",
          category: "内部",
          isVisible: false,
        }),
      );

      expect(bookmarks.listPublic()).toHaveLength(1);
      expect(bookmarks.listPublicCategories()).toEqual([
        { name: "技术文档", count: 1 },
      ]);

      // Global search returns both article and public bookmark (hiding private bookmark)
      const ftsAll = search.search({ q: "SQLite", limit: 20 });
      expect(ftsAll.strategy).toBe("fts5");
      expect(ftsAll.items.map((i) => i.kind).sort()).toEqual([
        "bookmark",
        "post",
      ]);

      // Bookmark-only filter
      const onlyBookmarks = search.search({
        q: "SQLite",
        kind: "bookmark",
        limit: 20,
      });
      expect(onlyBookmarks.total).toBe(1);
      expect(onlyBookmarks.items[0]?.url).toBe(b1.url);
      expect(onlyBookmarks.items[0]?.category).toBe("技术文档");

      // Short (<3 chars) LIKE fallback finds bookmarks too
      const shortHit = search.search({
        q: "文档",
        kind: "bookmark",
        limit: 20,
      });
      expect(shortHit.strategy).toBe("like");
      expect(shortHit.total).toBe(1);
      expect(shortHit.items[0]?.id).toBe(b1.id);
    } finally {
      sqlite.close();
    }
  });

  it("supports multiple music playlists with isolated tracks and switching", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const music = createMusicService(createDb(sqlite));

      // Default playlist auto-initializes
      const initial = music.listAdminPlaylists();
      expect(initial).toHaveLength(1);
      const defaultPl = initial[0]!;

      const jazz = music.createPlaylist({
        title: "雨夜爵士",
        slug: "rainy-jazz",
        description: "适合雨天阅读",
        cover: "",
        sourceMode: "tracks",
        neteasePlaylistId: "",
        neteaseSongIds: "",
        sortOrder: 1,
        isVisible: true,
      });

      music.createTrack({
        playlistId: defaultPl.id,
        title: "Default Track",
        artist: "Artist A",
        album: "",
        cover: "",
        audioUrl: "https://cdn.example.com/a.mp3",
        durationSeconds: 120,
        sortOrder: 0,
        isVisible: true,
      });
      music.createTrack({
        playlistId: jazz.id,
        title: "Blue in Green",
        artist: "Miles Davis",
        album: "Kind of Blue",
        cover: "",
        audioUrl: "https://cdn.example.com/jazz.mp3",
        durationSeconds: 320,
        sortOrder: 0,
        isVisible: true,
      });

      const resDefault = await music.getPlayablePlaylist();
      expect(resDefault.playlists).toHaveLength(2);
      expect(resDefault.activePlaylist?.slug).toBe(defaultPl.slug);
      expect(resDefault.songs.map((s) => s.title)).toEqual(["Default Track"]);

      const resJazz = await music.getPlayablePlaylist(undefined, "rainy-jazz");
      expect(resJazz.activePlaylist?.slug).toBe("rainy-jazz");
      expect(resJazz.songs.map((s) => s.title)).toEqual(["Blue in Green"]);

      music.deletePlaylist(jazz.id);
      // Deleting the last remaining playlist is rejected
      expect(() => music.deletePlaylist(defaultPl.id)).toThrow();
    } finally {
      sqlite.close();
    }
  });

  it("manages memos with inline #tags, likes, now page config, and universal comments", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const memos = createMemosService(db);
      const nowService = createNowService(db);
      const comments = createCommentsService(db);
      const reactions = createReactionsService(db);
      const posts = createPostsService(db);
      const albums = createAlbumsService(db);

      // 1. Memos
      const m1 = memos.create(
        createMemoInput.parse({
          content: "今天用 SQLite 重构了访问统计，丝滑得很！ #技术 #独立开发",
          mood: "深夜书房",
          isPinned: true,
          isPublic: true,
        }),
      );
      expect(m1.tagList).toEqual(["技术", "独立开发"]);

      const likeRes = reactions.likeMemo(m1.id, "visitor-a");
      expect(likeRes).toEqual({ likes: 1, liked: true });
      expect(reactions.getMemoLikedIds([m1.id], "visitor-a")).toEqual([m1.id]);

      // 2. Now page
      const savedNow = nowService.save({
        title: "此刻 · 2026 冬",
        subtitle: "保持慢节奏输入与输出",
        location: "上海",
        status: "写代码与喝手冲",
        sections: [
          {
            id: "doing",
            label: "在忙什么",
            subtitle: "Focusing",
            items: [
              {
                id: "d1",
                title: "打磨 Folio 新版本",
                note: "上线书签、碎碎念和留言板",
                status: "进行中",
                url: "",
              },
            ],
          },
        ],
        markdown: "这个月打算读完两本纸质书。",
      });
      expect(savedNow.updatedAt).toBeTruthy();
      expect(nowService.get().location).toBe("上海");

      // 3. Comments on guestbook, post, memo, photo + replies + moderation
      const post = posts.create({
        kind: "post",
        maturity: null,
        title: "欢迎评论的文章",
        slug: "commentable-post",
        summary: "",
        content: "Hello",
        cover: "",
        tags: [],
        status: "published",
        isPinned: false,
      });
      const alb = albums.createAlbum({
        title: "街拍",
        slug: "street",
        description: "",
        cover: "",
        sortOrder: 0,
        isPublic: true,
      });
      const ph = albums.addPhoto({
        albumId: alb.id,
        title: "黄昏电车",
        caption: "",
        url: "https://img.example.com/tram.jpg",
        remotePath: "tram.jpg",
        width: 1200,
        height: 800,
        sizeBytes: 12000,
        mime: "image/jpeg",
        location: "",
        camera: "",
        takenAt: "",
        sortOrder: 0,
      });

      const gb1 = comments.createPublic(
        createCommentInput.parse({
          targetType: "guestbook",
          authorName: "路人甲",
          authorEmail: "guest@example.com",
          content: "很喜欢这个纸感风格！",
        }),
        { visitorKey: "v1" },
      );
      expect(gb1.status).toBe("approved");

      // Admin reply attaches to guestbook thread with isAdmin=true
      const adminRep = comments.replyAsAdmin(
        gb1.comment.id,
        "感谢来访！",
        "站长",
      );
      expect(adminRep.isAdmin).toBe(true);

      const gbList = comments.listPublic("guestbook", 0);
      expect(gbList.total).toBe(2);
      expect(gbList.items[0]?.replies).toHaveLength(1);
      expect("authorEmail" in (gbList.items[0] ?? {})).toBe(false);

      // Post & photo comments
      comments.createPublic(
        createCommentInput.parse({
          targetType: "post",
          targetId: post.id,
          authorName: "读者",
          content: "写得很清楚",
        }),
        { visitorKey: "v2" },
      );
      comments.createPublic(
        createCommentInput.parse({
          targetType: "photo",
          targetId: ph.id,
          authorName: "摄影友",
          content: "光线真好",
        }),
        { visitorKey: "v3" },
      );
      expect(comments.listPublic("post", post.id).total).toBe(1);
      expect(comments.listPublic("photo", ph.id).total).toBe(1);

      // Memo comment updates memo.commentCount
      const memoCmt = comments.createPublic(
        createCommentInput.parse({
          targetType: "memo",
          targetId: m1.id,
          authorName: "朋友",
          content: "SQLite 确实香！",
        }),
        { visitorKey: "v4" },
      );
      expect(memos.getById(m1.id)?.commentCount).toBe(1);

      // Honeypot marks comment as spam
      const spamRes = comments.createPublic(
        createCommentInput.parse({
          targetType: "guestbook",
          authorName: "Bot",
          content: "Buy cheap links",
          honeypot: "http://spam.bot",
        }),
        { visitorKey: "bot" },
      );
      expect(spamRes.status).toBe("spam");

      // Moderation mode puts visitor comments in pending queue until approved
      comments.saveModerationSettings({ requireApproval: true });
      const pendingRes = comments.createPublic(
        createCommentInput.parse({
          targetType: "memo",
          targetId: m1.id,
          authorName: "新访客",
          content: "待审核的回应",
        }),
        { visitorKey: "v5" },
      );
      expect(pendingRes.status).toBe("pending");
      expect(memos.getById(m1.id)?.commentCount).toBe(1);

      comments.updateStatus(pendingRes.comment.id, "approved");
      expect(memos.getById(m1.id)?.commentCount).toBe(2);

      comments.delete(memoCmt.comment.id);
      expect(memos.getById(m1.id)?.commentCount).toBe(1);

      // Tag filter matches both field-tagged and legacy inline-#tag-only memos
      const taggedField = memos.create({
        content: "字段标签记录",
        images: [],
        tags: "reading",
        mood: "",
        isPinned: false,
        isPublic: true,
      });
      sqlite
        .prepare(
          "INSERT INTO memo (content, images_json, tags, mood, is_pinned, is_public, likes, comment_count, created_at, updated_at) VALUES (?, '[]', '', '', 0, 1, 0, 0, ?, ?)",
        )
        .run("行内标签 #reading 补充", Date.now(), Date.now());
      const readingList = memos.listPublic({ tag: "reading", page: 1, size: 10 });
      expect(readingList.total).toBe(2);
      expect(readingList.items.some((m) => m.id === taggedField.id)).toBe(true);
    } finally {
      sqlite.close();
    }
  });
});
