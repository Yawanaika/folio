import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { createAlbumsService } from "@/server/modules/albums";
import { createMemoInput, createMemosService } from "@/server/modules/memos";
import { createPostInput, createPostsService } from "@/server/modules/posts";
import { createSettingsService } from "@/server/modules/settings";
import { createCommentInput } from "./contracts";
import { deliverCommentWebhook, signCommentWebhook } from "./notify";
import { createCommentsService } from "./service";

describe("comment webhook payloads, catch-up queries, and post auto-slug", () => {
  it("resolves notification target context for post, note, memo, photo, guestbook, and parent replies", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const memos = createMemosService(db);
      const albums = createAlbumsService(db);
      const comments = createCommentsService(db);

      const article = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "Next.js 16 折腾笔记",
          content: "正文",
          status: "published",
        }),
      );
      expect(article.slug).toBe("next-js-16");

      const secondArticle = posts.create(
        createPostInput.parse({
          kind: "post",
          title: "Next.js 16 折腾笔记",
          content: "第二篇",
          status: "published",
        }),
      );
      expect(secondArticle.slug).not.toBe(article.slug);
      expect(secondArticle.slug).toMatch(/^next-js-16-[0-9a-f]{6}$/);

      const note = posts.create(
        createPostInput.parse({
          kind: "note",
          title: "纯中文花园笔记",
          content: "记录灵感",
          status: "published",
        }),
      );
      expect(note.slug).toMatch(/^note-\d{8}-[0-9a-f]{6}$/);

      const memoItem = memos.create(
        createMemoInput.parse({
          content: "今天去海边看了一场非常温柔的日落，海风很舒服。",
          isPublic: true,
        }),
      );

      const albumItem = albums.createAlbum({
        title: "秋日胶片",
        slug: "autumn-film",
        description: "",
        cover: "",
        sortOrder: 0,
        isPublic: true,
      });
      const photoItem = albums.addPhoto({
        albumId: albumItem.id,
        title: "落日余晖",
        caption: "",
        url: "https://img.example.com/sunset.jpg",
        remotePath: "sunset.jpg",
        width: 1200,
        height: 800,
        sizeBytes: 120000,
        mime: "image/jpeg",
        location: "",
        camera: "",
        takenAt: "",
        sortOrder: 0,
      });

      const postComment = comments.createPublic(
        createCommentInput.parse({
          targetType: "post",
          targetId: article.id,
          authorName: "张三",
          content: "写得很清楚！",
        }),
        { visitorKey: "v1" },
      );

      const postReply = comments.createPublic(
        createCommentInput.parse({
          targetType: "post",
          targetId: article.id,
          parentId: postComment.comment.id,
          authorName: "李四",
          content: "同感，一步跑通。",
        }),
        { visitorKey: "v2" },
      );

      const noteComment = comments.createPublic(
        createCommentInput.parse({
          targetType: "post",
          targetId: note.id,
          authorName: "王五",
          content: "笔记很有启发",
        }),
        { visitorKey: "v3" },
      );

      const memoComment = comments.createPublic(
        createCommentInput.parse({
          targetType: "memo",
          targetId: memoItem.id,
          authorName: "赵六",
          content: "拍得真好看",
        }),
        { visitorKey: "v4" },
      );

      const photoComment = comments.createPublic(
        createCommentInput.parse({
          targetType: "photo",
          targetId: photoItem.id,
          authorName: "钱七",
          content: "色彩太棒了",
        }),
        { visitorKey: "v5" },
      );

      const guestbookComment = comments.createPublic(
        createCommentInput.parse({
          targetType: "guestbook",
          targetId: 0,
          authorName: "访客甲",
          content: "来踩踩留言板",
        }),
        { visitorKey: "v6" },
      );

      const spamComment = comments.createPublic(
        createCommentInput.parse({
          targetType: "guestbook",
          targetId: 0,
          authorName: "BotSpam",
          content: "buy now",
          honeypot: "filled",
        }),
        { visitorKey: "v7" },
      );

      const adminComment = comments.createPublic(
        createCommentInput.parse({
          targetType: "guestbook",
          targetId: 0,
          authorName: "博主",
          content: "欢迎常来",
        }),
        { visitorKey: "admin", isAdmin: true, adminName: "博主" },
      );

      const siteUrl = "https://blog.example.com";

      const replyPayload = comments.buildNotificationPayload(
        postReply.comment.id,
        siteUrl,
      );
      expect(replyPayload?.comment.target.label).toBe(
        "文章《Next.js 16 折腾笔记》",
      );
      expect(replyPayload?.comment.target.url).toBe(
        `https://blog.example.com/posts/next-js-16#comment-${postReply.comment.id}`,
      );
      expect(replyPayload?.comment.parent).toEqual({
        id: postComment.comment.id,
        authorName: "张三",
        excerpt: "写得很清楚！",
      });

      const notePayload = comments.buildNotificationPayload(
        noteComment.comment.id,
        siteUrl,
      );
      expect(notePayload?.comment.target.label).toBe("笔记《纯中文花园笔记》");
      expect(notePayload?.comment.target.postKind).toBe("note");
      expect(notePayload?.comment.target.href).toContain(`/notes/${note.slug}`);

      const memoPayload = comments.buildNotificationPayload(
        memoComment.comment.id,
        siteUrl,
      );
      expect(memoPayload?.comment.target.type).toBe("memo");
      expect(memoPayload?.comment.target.label).toContain(
        `动态 #${memoItem.id}：「今天去海边`,
      );
      expect(memoPayload?.comment.target.url).toBe(
        `https://blog.example.com/memos#memo-${memoItem.id}`,
      );

      const photoPayload = comments.buildNotificationPayload(
        photoComment.comment.id,
        siteUrl,
      );
      expect(photoPayload?.comment.target.label).toBe(
        "相册《秋日胶片》· 照片「落日余晖」",
      );
      expect(photoPayload?.comment.target.thumbnailUrl).toBe(
        "https://img.example.com/sunset.jpg",
      );
      expect(photoPayload?.comment.target.url).toBe(
        "https://blog.example.com/photos?album=autumn-film",
      );

      const guestPayload = comments.buildNotificationPayload(
        guestbookComment.comment.id,
        siteUrl,
      );
      expect(guestPayload?.comment.target.label).toBe("留言板");
      expect(guestPayload?.comment.target.url).toBe(
        `https://blog.example.com/guestbook#comment-${guestbookComment.comment.id}`,
      );

      expect(
        comments.buildNotificationPayload(spamComment.comment.id, siteUrl),
      ).toBeNull();
      expect(
        comments.buildNotificationPayload(adminComment.comment.id, siteUrl),
      ).toBeNull();

      // Catch-up query skips spam & admin and orders ascending by id
      const catchUp = comments.listAdmin({
        afterId: postComment.comment.id,
        excludeAdmin: true,
        excludeSpam: true,
      });
      expect(catchUp.items.map((item) => item.id)).toEqual([
        postReply.comment.id,
        noteComment.comment.id,
        memoComment.comment.id,
        photoComment.comment.id,
        guestbookComment.comment.id,
      ]);
      expect(catchUp.items[0]?.parent?.authorName).toBe("张三");
    } finally {
      sqlite.close();
    }
  });

  it("signs webhook payloads and retries transient 5xx responses", async () => {
    const payload = {
      event: "comment.created" as const,
      deliveryId: "del-1",
      occurredAt: "2026-12-13T03:30:00.000Z",
      comment: {
        id: 7,
        status: "approved" as const,
        content: "hello",
        createdAt: "2026-12-13T03:30:00.000Z",
        author: {
          name: "Alice",
          email: "",
          url: "",
          provider: "" as const,
          profileUrl: "",
          isAdmin: false,
        },
        target: {
          type: "guestbook" as const,
          id: 0,
          label: "留言板",
          title: "留言板",
          excerpt: "",
          postKind: "" as const,
          albumTitle: "",
          albumSlug: "",
          href: "/guestbook#comment-7",
          url: "https://blog.example.com/guestbook#comment-7",
          thumbnailUrl: "",
        },
        parent: null,
      },
    };

    const secret = "s".repeat(40);
    const seenHeaders: Array<Headers> = [];
    let calls = 0;

    const result = await deliverCommentWebhook(
      payload,
      {
        url: "http://doro-bot:8090/internal/webhooks/comment",
        secret,
        retryDelaysMs: [1, 1],
      },
      {
        nowSeconds: () => 1765596600,
        sleep: async () => {},
        fetcher: async (_input, init) => {
          calls += 1;
          seenHeaders.push(new Headers(init?.headers));
          if (calls === 1) {
            return new Response("upstream busy", { status: 503 });
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      },
    );

    expect(result).toEqual({ delivered: true, attempts: 2, status: 200 });
    expect(seenHeaders[0]?.get("x-folio-event")).toBe("comment.created");
    expect(seenHeaders[0]?.get("x-folio-timestamp")).toBe("1765596600");
    expect(seenHeaders[0]?.get("x-folio-signature")).toBe(
      signCommentWebhook(secret, 1765596600, JSON.stringify(payload)),
    );
  });

  it("does not retry permanent 401 failures", async () => {
    let calls = 0;
    const result = await deliverCommentWebhook(
      {
        event: "comment.created",
        deliveryId: "del-2",
        occurredAt: "2026-12-13T03:30:00.000Z",
        comment: {
          id: 8,
          status: "approved",
          content: "test",
          createdAt: "2026-12-13T03:30:00.000Z",
          author: {
            name: "Bob",
            email: "",
            url: "",
            provider: "",
            profileUrl: "",
            isAdmin: false,
          },
          target: {
            type: "guestbook",
            id: 0,
            label: "留言板",
            title: "留言板",
            excerpt: "",
            postKind: "",
            albumTitle: "",
            albumSlug: "",
            href: "/guestbook#comment-8",
            url: "https://blog.example.com/guestbook#comment-8",
            thumbnailUrl: "",
          },
          parent: null,
        },
      },
      {
        url: "http://doro-bot:8090/internal/webhooks/comment",
        secret: "k".repeat(40),
        retryDelaysMs: [1, 1],
      },
      {
        sleep: async () => {},
        fetcher: async () => {
          calls += 1;
          return new Response("unauthorized", { status: 401 });
        },
      },
    );

    expect(calls).toBe(1);
    expect(result.delivered).toBe(false);
    expect(result.status).toBe(401);
  });

  it("uses site author name and hero avatar for admin comments and replies", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const settings = createSettingsService(db);
      const comments = createCommentsService(db);

      settings.upsertMany({
        settings: {
          "site.author": "Yawanaika",
          "site.hero": { avatar: "/m/avatar.svg" },
        },
      });

      const visitor = comments.createPublic(
        createCommentInput.parse({
          targetType: "guestbook",
          targetId: 0,
          authorName: "访客",
          content: "你好！",
        }),
        { visitorKey: "v-1" },
      );

      const reply = comments.replyAsAdmin(
        visitor.comment.id,
        "欢迎常来！",
        "Owner",
      );
      expect(reply.authorName).toBe("Yawanaika");
      expect(reply.authorAvatar).toBe("/m/avatar.svg");
      expect(reply.isAdmin).toBe(true);

      const listed = comments.listPublic("guestbook", 0);
      expect(listed.items[0]?.replies[0]?.authorName).toBe("Yawanaika");
      expect(listed.items[0]?.replies[0]?.authorAvatar).toBe("/m/avatar.svg");

      // Updating site author/avatar keeps existing pure-admin replies in sync
      settings.upsertMany({
        settings: {
          "site.author": "NewName",
          "site.hero": { avatar: "/m/new-avatar.webp" },
        },
      });
      const updatedList = comments.listPublic("guestbook", 0);
      expect(updatedList.items[0]?.replies[0]?.authorName).toBe("NewName");
      expect(updatedList.items[0]?.replies[0]?.authorAvatar).toBe(
        "/m/new-avatar.webp",
      );
    } finally {
      sqlite.close();
    }
  });

  it("builds admin reply notification payload with actual target URL and auto-approves pending parent", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const comments = createCommentsService(db);

      // Enable approval so visitor comment starts pending
      comments.saveModerationSettings({
        requireApproval: true,
        allowGuestComments: true,
      });

      const post = posts.create({
        kind: "post",
        title: "性能调优实录",
        slug: "perf-tuning-notes",
        summary: "",
        content: "正文",
        cover: "",
        tags: [],
        status: "published",
        isPinned: false,
      });

      const visitor = comments.createPublic(
        createCommentInput.parse({
          targetType: "post",
          targetId: post.id,
          authorName: "访客",
          authorEmail: "reader@example.com",
          content: "请问缓存怎么失效？",
        }),
        { visitorKey: "v-pending" },
      );
      expect(
        comments
          .listAdmin({ status: "pending" })
          .items.some((item) => item.id === visitor.comment.id),
      ).toBe(true);

      const reply = comments.replyAsAdmin(
        visitor.comment.id,
        "通过领域 epoch 精确失效。",
        "博主",
      );

      // Default buildNotificationPayload skips admin comments (for bot webhooks),
      // while allowAdmin: true resolves the real post target for reply emails.
      expect(
        comments.buildNotificationPayload(reply.id, "https://blog.example.com"),
      ).toBeNull();

      const adminReplyPayload = comments.buildNotificationPayload(
        reply.id,
        "https://blog.example.com",
        { allowAdmin: true },
      );
      expect(adminReplyPayload?.comment.target.label).toBe("文章《性能调优实录》");
      expect(adminReplyPayload?.comment.target.url).toBe(
        `https://blog.example.com/posts/perf-tuning-notes#comment-${reply.id}`,
      );

      // Replying as admin auto-approved the pending parent so the thread is visible
      const pub = comments.listPublic("post", post.id);
      expect(pub.total).toBe(2);
      expect(pub.items[0]?.id).toBe(visitor.comment.id);
      expect(pub.items[0]?.replies[0]?.id).toBe(reply.id);
    } finally {
      sqlite.close();
    }
  });
});
