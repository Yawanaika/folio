import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { openDatabase } from "@/server/db/open";
import { media, memo, project } from "@/server/db/schema";
import { renderMarkdown, renderMarkdownWithTocCached } from "@/server/markdown";
import {
  buildUnsubscribeToken,
  createCommentMailerStore,
  verifyUnsubscribeToken,
} from "@/server/modules/comments/mailer";
import { createCommentsService } from "@/server/modules/comments/service";
import { invalidateBlurredPreviewCache } from "@/server/modules/media/blur";
import { createMediaService } from "@/server/modules/media/service";
import { createPostsService } from "@/server/modules/posts/service";
import { createSearchService } from "@/server/modules/search/service";

describe("P0-P2 integrated capabilities", () => {
  it("promotes due scheduled posts during search and searches memos/projects", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const search = createSearchService(sqlite);

      posts.create({
        kind: "post",
        title: "延迟定时发布测试",
        slug: "due-scheduled-search",
        summary: "到达时间后搜索应自动可见",
        content: "这是一篇验证定时发布自动晋升的文章。",
        cover: "",
        tags: [],
        status: "scheduled",
        isPinned: false,
        scheduledAt: new Date(Date.now() - 60_000).toISOString(),
      });

      db.insert(memo)
        .values({
          content: "今天研究了 Cloudflare R2 的免费额度",
          tags: "Cloudflare",
          imagesJson: [],
          isPublic: true,
        })
        .run();

      db.insert(project)
        .values({
          title: "Folio 数字花园",
          slug: "folio-garden",
          tagline: "单进程个人站点",
          description: "Next.js + SQLite",
          techStack: "TypeScript, SQLite",
          isVisible: true,
        })
        .run();

      const postRes = search.search({ q: "延迟定时发布", limit: 10 });
      expect(postRes.items.some((i) => i.slug === "due-scheduled-search")).toBe(true);

      const memoRes = search.search({ q: "Cloudflare", kind: "memo", limit: 10 });
      expect(memoRes.items).toHaveLength(1);
      expect(memoRes.items[0]?.kind).toBe("memo");

      const projRes = search.search({ q: "数字花园", kind: "project", limit: 10 });
      expect(projRes.items).toHaveLength(1);
      expect(projRes.items[0]?.kind).toBe("project");
    } finally {
      sqlite.close();
    }
  });

  it("enforces comment spam rules, batch moderation, and email unsubscribe tokens", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const comments = createCommentsService(db);
      const mailer = createCommentMailerStore(db);

      comments.saveModerationSettings({
        requireApproval: false,
        allowGuestComments: true,
        blockedKeywords: ["违规广告"],
        maxLinks: 1,
        turnstileEnabled: false,
        turnstileSiteKey: "",
      });

      const spamRes = comments.createPublic(
        {
          targetType: "guestbook",
          targetId: 0,
          authorName: "Bot",
          authorEmail: "",
          authorUrl: "",
          content: "这是违规广告信息",
          honeypot: "",
          turnstileToken: "",
        },
        { visitorKey: "v1" },
      );
      expect(spamRes.status).toBe("spam");

      const linkPending = comments.createPublic(
        {
          targetType: "guestbook",
          targetId: 0,
          authorName: "Guest",
          authorEmail: "guest@example.com",
          authorUrl: "",
          content: "看这里 https://a.example.com 和 https://b.example.com",
          honeypot: "",
          turnstileToken: "",
        },
        { visitorKey: "v2" },
      );
      expect(linkPending.status).toBe("pending");

      const approved = comments.batchAction({
        action: "approve",
        ids: [linkPending.comment.id],
      });
      expect(approved.affected).toBe(1);

      const purged = comments.batchAction({ action: "purge_spam" });
      expect(purged.affected).toBe(1);

      const token = buildUnsubscribeToken("Guest@Example.com");
      expect(verifyUnsubscribeToken(token)).toBe("guest@example.com");
      expect(verifyUnsubscribeToken(`${token}tampered`)).toBeNull();
      expect(mailer.isOptedOut("guest@example.com")).toBe(false);
      mailer.optOut("guest@example.com");
      expect(mailer.isOptedOut("GUEST@example.com")).toBe(true);
    } finally {
      sqlite.close();
    }
  });

  it("detects media references before deletion and lists orphan media", async () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const posts = createPostsService(db);
      const mediaService = createMediaService(db);

      const used = db
        .insert(media)
        .values({
          storage: "imagebed",
          remotePath: "folio/used-cover.png",
          url: "/m/folio/used-cover.png",
          mime: "image/png",
          width: 800,
          height: 600,
          sizeBytes: 12345,
        })
        .returning()
        .get();

      const orphan = db
        .insert(media)
        .values({
          storage: "imagebed",
          remotePath: "folio/unused-orphan.png",
          url: "/m/folio/unused-orphan.png",
          mime: "image/png",
          width: 400,
          height: 400,
          sizeBytes: 4567,
        })
        .returning()
        .get();

      posts.create({
        kind: "post",
        title: "带封面的文章",
        slug: "post-with-media",
        summary: "",
        content: "正文引用图片：![图](/m/folio/used-cover.png)",
        cover: "/m/folio/used-cover.png",
        tags: [],
        status: "published",
        isPinned: false,
      });

      const refs = mediaService.getReferences(used.id);
      expect(refs.length).toBeGreaterThan(0);

      const orphans = mediaService.listOrphans();
      expect(orphans.map((o) => o.id)).toEqual([orphan.id]);

      await expect(mediaService.delete(used.id)).rejects.toThrow(/正在被站内内容引用/);
      const forced = await mediaService.delete(used.id, { force: true });
      expect(forced.id).toBe(used.id);
    } finally {
      sqlite.close();
    }
  });

  it("renders callouts, external link rel/target, math expressions, related posts, and cache invalidation", async () => {
    const html = await renderMarkdown(
      `> [!TIP] 小技巧\n> 记住公式 $E = mc^2$ 和外部链接 [官网](https://example.com)。\n\n$$\\sum_{i=1}^n i = \\frac{n(n+1)}{2}$$`,
    );
    expect(html).toContain('class="prose-callout prose-callout-tip"');
    expect(html).toContain("小技巧");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('class="prose-math-inline"');
    expect(html).toContain('class="prose-math-block"');
    expect(html).toContain("∑");

    const first = await renderMarkdownWithTocCached("k1", "## 标题\n\n内容");
    const second = await renderMarkdownWithTocCached("k1", "## 标题\n\n内容");
    expect(second).toBe(first);
    invalidateBlurredPreviewCache();
    const third = await renderMarkdownWithTocCached("k1", "## 标题\n\n内容");
    expect(third).not.toBe(first);

    // Related posts ranking
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const posts = createPostsService(createDb(sqlite));
      posts.create({
        kind: "post",
        title: "文章 A",
        slug: "post-a",
        summary: "",
        content: "a",
        cover: "",
        tags: ["SQLite", "Next.js"],
        status: "published",
        isPinned: false,
      });
      posts.create({
        kind: "post",
        title: "文章 B",
        slug: "post-b",
        summary: "",
        content: "b",
        cover: "",
        tags: ["SQLite", "Next.js"],
        status: "published",
        isPinned: false,
      });
      posts.create({
        kind: "post",
        title: "文章 C",
        slug: "post-c",
        summary: "",
        content: "c",
        cover: "",
        tags: ["SQLite"],
        status: "published",
        isPinned: false,
      });
      posts.create({
        kind: "post",
        title: "文章 D",
        slug: "post-d",
        summary: "",
        content: "d",
        cover: "",
        tags: ["Other"],
        status: "published",
        isPinned: false,
      });

      const detail = posts.getPublicBySlug("post-a");
      expect(detail?.related?.some((r) => r.slug === "post-c")).toBe(true);
    } finally {
      sqlite.close();
    }
  });
});
