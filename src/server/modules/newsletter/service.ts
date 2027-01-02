import "server-only";
import crypto from "node:crypto";
import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import { invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import {
  album,
  book,
  memo,
  newsletterBroadcast,
  newsletterSubscriber,
  post,
} from "@/server/db/schema";
import { getPublicSiteUrl } from "@/server/env";
import { errors } from "@/server/http/errors";
import { renderMarkdown } from "@/server/markdown";
import {
  createCommentMailerStore,
  dispatchReplyEmail,
} from "@/server/modules/comments/mailer";
import {
  createSiteMediaRewriter,
  redactBlurredUrlsInText,
} from "@/server/modules/media/blur";
import { extractPlainExcerpt } from "@/server/modules/settings/metadata";
import { createPostsService } from "@/server/modules/posts/service";
import { createSettingsService } from "@/server/modules/settings/service";
import type { PublicHostResolver } from "@/server/storage/public-ip";
import {
  broadcastNewsletterInput,
  sendTestNewsletterInput,
  type BroadcastNewsletterInput,
  type NewsletterAdminOverview,
  type NewsletterBroadcastDto,
  type NewsletterMonthlyDigest,
  type NewsletterPreviewResult,
  type SendTestNewsletterInput,
  type SubscribeNewsletterInput,
} from "./contracts";

function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function absolutizeEmailHtml(html: string, siteUrl: string): string {
  const base = siteUrl.replace(/\/+$/, "");
  return html.replace(
    /\b(src|href)="(\/[^"]*)"/g,
    (_m, attr: string, rel: string) => `${attr}="${base}${rel}"`,
  );
}

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function createNewsletterService(db: AppDatabase) {
  const mailerStore = createCommentMailerStore(db);
  const settingsService = createSettingsService(db);

  return {
    async subscribe(
      input: SubscribeNewsletterInput,
      fetcher: typeof fetch = fetch,
      options?: { resolveHost?: PublicHostResolver },
    ): Promise<{ status: "pending" | "already_active"; message: string }> {
      // Silently absorb bots filling honeypot
      if (input.honeypot.trim().length > 0) {
        return {
          status: "pending",
          message: "确认邮件已发送，请查收收件箱完成订阅。",
        };
      }

      const email = input.email.trim().toLowerCase();
      const existing = db
        .select()
        .from(newsletterSubscriber)
        .where(eq(newsletterSubscriber.email, email))
        .get();

      if (existing && existing.status === "active") {
        return {
          status: "already_active",
          message: "该邮箱已订阅，无需重复确认。",
        };
      }

      const mailConfig = mailerStore.getRuntimeMailConfig();
      if (!mailConfig) {
        throw errors.badRequest(
          "站点尚未配置邮件发送通道，请管理员先在「评论留言 → 高级设置」中配置 Resend、SMTP 或邮件网关。",
        );
      }

      const rawConfirmToken = crypto.randomBytes(24).toString("base64url");
      const confirmHash = hashToken(rawConfirmToken);
      const unsubToken =
        existing?.unsubscribeToken ||
        crypto.randomBytes(20).toString("base64url");
      const now = new Date();

      if (existing) {
        db.update(newsletterSubscriber)
          .set({
            status: "pending",
            confirmTokenHash: confirmHash,
            unsubscribedAt: null,
            updatedAt: now,
          })
          .where(eq(newsletterSubscriber.id, existing.id))
          .run();
      } else {
        db.insert(newsletterSubscriber)
          .values({
            email,
            status: "pending",
            confirmTokenHash: confirmHash,
            unsubscribeToken: unsubToken,
            createdAt: now,
            updatedAt: now,
          })
          .run();
      }
      invalidateDbCache(db, ["newsletter"]);

      const siteUrl = getPublicSiteUrl();
      const siteTitle = settingsService.getPublic().title || "Folio";
      const confirmUrl = `${siteUrl}/api/newsletter/confirm?token=${encodeURIComponent(rawConfirmToken)}`;

      const subject = `[${siteTitle}] 请确认你的文章订阅`;
      const text = [
        `你好：`,
        ``,
        `你刚申请订阅「${siteTitle}」的新文章推送。`,
        `请点击下方链接完成确认（如非本人操作，忽略本邮件即可）：`,
        ``,
        confirmUrl,
      ].join("\n");

      const html = `<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:24px;background:#f7f5f0;color:#1f1d1a;font-family:system-ui,-apple-system,sans-serif;line-height:1.7;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e6dfd4;border-radius:10px;padding:24px;">
    <p style="margin:0 0 10px;font-size:12px;letter-spacing:0.12em;color:#8b3a2b;text-transform:uppercase;">${escapeHtml(siteTitle)}</p>
    <h2 style="margin:0 0 12px;font-size:18px;">确认订阅新文章通讯</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#4e4a44;">点击下方按钮即可完成订阅确认。如非本人操作，直接忽略此邮件即可。</p>
    <p style="margin:0 0 16px;">
      <a href="${escapeHtml(confirmUrl)}" style="display:inline-block;padding:10px 18px;background:#1f1d1a;color:#faf8f5;text-decoration:none;border-radius:6px;font-size:14px;">确认订阅</a>
    </p>
    <p style="margin:0;font-size:12px;color:#8a8278;word-break:break-all;">如按钮无法点击，请复制链接打开：${escapeHtml(confirmUrl)}</p>
  </div>
</body>
</html>`;

      const ok = await dispatchReplyEmail(
        { to: email, subject, html, text },
        mailConfig,
        fetcher,
        options,
      );
      if (!ok) {
        throw errors.upstream("确认邮件发送失败，请稍后重试");
      }

      return {
        status: "pending",
        message: "确认邮件已发送，请查收收件箱点击链接完成订阅。",
      };
    },

    confirm(rawToken: string): { ok: boolean; email?: string } {
      const clean = rawToken.trim();
      if (!clean || clean.length > 128) return { ok: false };
      const hashed = hashToken(clean);
      const row = db
        .select()
        .from(newsletterSubscriber)
        .where(
          and(
            eq(newsletterSubscriber.confirmTokenHash, hashed),
            eq(newsletterSubscriber.status, "pending"),
          ),
        )
        .get();
      if (!row) return { ok: false };
      const now = new Date();
      const updated = db
        .update(newsletterSubscriber)
        .set({
          status: "active",
          confirmTokenHash: "",
          confirmedAt: now,
          unsubscribedAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(newsletterSubscriber.id, row.id),
            eq(newsletterSubscriber.status, "pending"),
          ),
        )
        .run();
      if (updated.changes === 0) return { ok: false };
      invalidateDbCache(db, ["newsletter"]);
      return { ok: true, email: row.email };
    },

    unsubscribe(token: string): { ok: boolean; email?: string } {
      const clean = token.trim();
      if (!clean || clean.length > 128) return { ok: false };
      const row = db
        .select()
        .from(newsletterSubscriber)
        .where(eq(newsletterSubscriber.unsubscribeToken, clean))
        .get();
      if (!row) return { ok: false };
      const now = new Date();
      db.update(newsletterSubscriber)
        .set({
          status: "unsubscribed",
          confirmTokenHash: "",
          unsubscribedAt: now,
          updatedAt: now,
        })
        .where(eq(newsletterSubscriber.id, row.id))
        .run();
      invalidateDbCache(db, ["newsletter"]);
      return { ok: true, email: row.email };
    },

    getAdminOverview(): NewsletterAdminOverview {
      const statusCounts = db
        .select({
          status: newsletterSubscriber.status,
          total: count(),
        })
        .from(newsletterSubscriber)
        .groupBy(newsletterSubscriber.status)
        .all();

      let active = 0;
      let pending = 0;
      let unsubscribed = 0;
      for (const row of statusCounts) {
        if (row.status === "active") active = row.total;
        else if (row.status === "pending") pending = row.total;
        else unsubscribed += row.total;
      }

      const subscribers = db
        .select()
        .from(newsletterSubscriber)
        .orderBy(desc(newsletterSubscriber.createdAt))
        .limit(200)
        .all();

      const broadcasts = db
        .select()
        .from(newsletterBroadcast)
        .orderBy(desc(newsletterBroadcast.createdAt))
        .limit(30)
        .all();

      return {
        mailConfigured: Boolean(mailerStore.getRuntimeMailConfig()),
        stats: { active, pending, unsubscribed },
        subscribers: subscribers.map((s) => ({
          id: s.id,
          email: s.email,
          status: s.status,
          confirmedAt: s.confirmedAt?.toISOString() ?? null,
          unsubscribedAt: s.unsubscribedAt?.toISOString() ?? null,
          createdAt: s.createdAt.toISOString(),
        })),
        broadcasts: broadcasts.map((b) => ({
          id: b.id,
          postId: b.postId ?? null,
          subject: b.subject,
          recipientCount: b.recipientCount,
          sentCount: b.sentCount,
          failedCount: b.failedCount,
          createdAt: b.createdAt.toISOString(),
        })),
      };
    },

    deleteSubscriber(id: number): void {
      const res = db
        .delete(newsletterSubscriber)
        .where(eq(newsletterSubscriber.id, id))
        .run();
      if (res.changes === 0) throw errors.notFound("订阅者不存在");
      invalidateDbCache(db, ["newsletter"]);
    },

    exportSubscribersCsv(): { filename: string; csv: string; count: number } {
      const rows = db
        .select()
        .from(newsletterSubscriber)
        .orderBy(desc(newsletterSubscriber.createdAt))
        .all();
      const header = [
        "email",
        "status",
        "confirmedAt",
        "unsubscribedAt",
        "createdAt",
      ]
        .map(csvCell)
        .join(",");
      const bodyLines = rows.map((r) =>
        [
          r.email,
          r.status,
          r.confirmedAt?.toISOString() ?? "",
          r.unsubscribedAt?.toISOString() ?? "",
          r.createdAt.toISOString(),
        ]
          .map(csvCell)
          .join(","),
      );
      const stamp = new Date().toISOString().slice(0, 10);
      return {
        filename: `folio-subscribers-${stamp}.csv`,
        csv: `\uFEFF${[header, ...bodyLines].join("\n")}\n`,
        count: rows.length,
      };
    },

    generateMonthlyDigest(days = 30): NewsletterMonthlyDigest {
      createPostsService(db).publishDueScheduledPosts();
      const safeDays = Math.min(365, Math.max(1, Math.floor(days)));
      const since = new Date(Date.now() - safeDays * 86_400_000);
      const siteUrl = getPublicSiteUrl().replace(/\/+$/, "");
      const siteTitle = settingsService.getPublic().title || "Folio";
      const now = new Date();
      const monthLabel = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月`;

      const recentPosts = db
        .select({
          title: post.title,
          slug: post.slug,
          kind: post.kind,
          summary: post.summary,
          publishedAt: post.publishedAt,
        })
        .from(post)
        .where(
          and(
            eq(post.status, "published"),
            eq(post.visibility, "public"),
            inArray(post.kind, ["post", "note"]),
            gte(post.publishedAt, since),
          ),
        )
        .orderBy(desc(post.publishedAt))
        .limit(20)
        .all();

      const recentMemos = db
        .select({
          id: memo.id,
          content: memo.content,
          createdAt: memo.createdAt,
        })
        .from(memo)
        .where(
          and(
            eq(memo.isPublic, true),
            eq(memo.visibility, "public"),
            gte(memo.createdAt, since),
          ),
        )
        .orderBy(desc(memo.createdAt))
        .limit(5)
        .all();

      const recentBooks = db
        .select({
          title: book.title,
          author: book.author,
          status: book.status,
          review: book.review,
        })
        .from(book)
        .where(and(eq(book.isVisible, true), gte(book.updatedAt, since)))
        .orderBy(desc(book.updatedAt))
        .limit(6)
        .all();

      const recentAlbums = db
        .select({
          title: album.title,
          slug: album.slug,
          photoCount: album.photoCount,
        })
        .from(album)
        .where(
          and(
            eq(album.isPublic, true),
            eq(album.visibility, "public"),
            gte(album.updatedAt, since),
          ),
        )
        .orderBy(desc(album.updatedAt))
        .limit(6)
        .all();

      const sections: string[] = [
        `各位朋友好，这是 **${siteTitle}** 近 ${safeDays} 天的书房更新合集：`,
        "",
      ];

      if (recentPosts.length > 0) {
        sections.push("## 新发布文章与笔记", "");
        for (const p of recentPosts) {
          const path =
            p.kind === "note"
              ? `/notes/${encodeURIComponent(p.slug)}`
              : `/posts/${encodeURIComponent(p.slug)}`;
          const tag = p.kind === "note" ? "笔记" : "长文";
          const safeSummary = p.summary
            ? redactBlurredUrlsInText(p.summary, db)
            : "";
          sections.push(
            `- [${tag}] [${p.title}](${siteUrl}${path})${safeSummary ? ` — ${safeSummary}` : ""}`,
          );
        }
        sections.push("");
      }

      if (recentBooks.length > 0) {
        sections.push("## 书架动态", "");
        for (const b of recentBooks) {
          const st =
            b.status === "read"
              ? "已读"
              : b.status === "reading"
                ? "在读"
                : "书单";
          sections.push(
            `- 《${b.title}》${b.author ? `（${b.author}）` : ""} · ${st}${b.review ? `：${b.review.slice(0, 80)}` : ""}`,
          );
        }
        sections.push("");
      }

      if (recentAlbums.length > 0) {
        sections.push("## 近期影集", "");
        for (const a of recentAlbums) {
          sections.push(
            `- [${a.title}](${siteUrl}/photos/${encodeURIComponent(a.slug)})（共 ${a.photoCount} 张）`,
          );
        }
        sections.push("");
      }

      if (recentMemos.length > 0) {
        sections.push("## 碎碎念精选", "");
        for (const m of recentMemos) {
          const safeMemo = redactBlurredUrlsInText(m.content, db);
          const snippet = extractPlainExcerpt(safeMemo, 90);
          sections.push(`- ${snippet}（[查看](${siteUrl}/memos/${m.id})）`);
        }
        sections.push("");
      }

      if (
        recentPosts.length === 0 &&
        recentBooks.length === 0 &&
        recentAlbums.length === 0 &&
        recentMemos.length === 0
      ) {
        sections.push("最近一段时间暂无公开更新，欢迎在此补充你的本期正文与近况分享。", "");
      }

      return {
        subject: `[${siteTitle}] ${monthLabel}更新月报`,
        markdown: sections.join("\n").trim(),
        counts: {
          posts: recentPosts.length,
          memos: recentMemos.length,
          books: recentBooks.length,
          albums: recentAlbums.length,
        },
      };
    },

    async composeIssue(
      rawInput: BroadcastNewsletterInput,
      unsubscribePlaceholder = "__UNSUBSCRIBE_URL__",
    ): Promise<{
      postId: number | null;
      subject: string;
      htmlTemplate: string;
      textTemplate: string;
    }> {
      const input = broadcastNewsletterInput.parse(rawInput);
      const resolvedMode = input.mode ?? (input.postId ? "post" : "custom");
      const siteUrl = getPublicSiteUrl().replace(/\/+$/, "");
      const siteTitle = settingsService.getPublic().title || "Folio";

      if (resolvedMode === "post") {
        const targetPost = db
          .select()
          .from(post)
          .where(eq(post.id, input.postId!))
          .get();
        if (!targetPost || targetPost.status !== "published") {
          throw errors.notFound("仅支持推送已发布的文章或笔记");
        }
        if (targetPost.visibility !== "public") {
          throw errors.validation("加密或仅登录可见的文章不可直接群发邮件");
        }
        const postPath =
          targetPost.kind === "note"
            ? `/notes/${targetPost.slug}`
            : targetPost.kind === "page"
              ? `/${targetPost.slug}`
              : `/posts/${targetPost.slug}`;
        const articleUrl = `${siteUrl}${postPath}`;
        const subject =
          input.customSubject.trim() ||
          `[${siteTitle}] 新文发布：${targetPost.title}`;
        const safeSummary = redactBlurredUrlsInText(
          targetPost.summary.trim(),
          db,
        );
        const safeContent = redactBlurredUrlsInText(targetPost.content, db);
        const summary = safeSummary || extractPlainExcerpt(safeContent, 220);

        const introBlock = input.introNote.trim()
          ? `<p style="margin:0 0 14px;font-size:14px;color:#4e4a44;white-space:pre-wrap;">${escapeHtml(input.introNote.trim())}</p>`
          : "";
        const htmlTemplate = `<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:24px;background:#f7f5f0;color:#1f1d1a;font-family:system-ui,-apple-system,sans-serif;line-height:1.75;">
  <div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e6dfd4;border-radius:10px;padding:26px;">
    <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.12em;color:#8b3a2b;text-transform:uppercase;">${escapeHtml(siteTitle)} · 书房来信</p>
    <h1 style="margin:0 0 12px;font-size:21px;line-height:1.35;">${escapeHtml(targetPost.title)}</h1>
    ${introBlock}
    ${summary ? `<p style="margin:0 0 18px;font-size:14px;color:#5c564e;">${escapeHtml(summary)}</p>` : ""}
    <p style="margin:0 0 20px;">
      <a href="${escapeHtml(articleUrl)}" style="display:inline-block;padding:10px 18px;background:#1f1d1a;color:#faf8f5;text-decoration:none;border-radius:6px;font-size:14px;">阅读全文 →</a>
    </p>
    <hr style="border:none;border-top:1px solid #eee8de;margin:20px 0 12px;" />
    <p style="margin:0;font-size:12px;color:#8a8278;">
      你收到这封邮件是因为曾订阅「${escapeHtml(siteTitle)}」。随时可点击 <a href="${unsubscribePlaceholder}" style="color:#8b3a2b;">一键退订</a>。
    </p>
  </div>
</body>
</html>`;
        const textTemplate = [
          `【${siteTitle}】${targetPost.title}`,
          ...(input.introNote.trim() ? ["", input.introNote.trim()] : []),
          ...(summary ? ["", summary] : []),
          "",
          `阅读全文：${articleUrl}`,
          "",
          `一键退订：${unsubscribePlaceholder}`,
        ].join("\n");

        return {
          postId: targetPost.id,
          subject,
          htmlTemplate,
          textTemplate,
        };
      }

      // Custom editorial issue / monthly digest
      const subject = input.customSubject.trim();
      const safeMarkdownBody = redactBlurredUrlsInText(input.markdownBody, db);
      const siteMediaRewriter = createSiteMediaRewriter(db).rewrite;
      const renderedBody = absolutizeEmailHtml(
        await renderMarkdown(safeMarkdownBody, undefined, siteMediaRewriter),
        siteUrl,
      );
      const safeIntroNote = redactBlurredUrlsInText(input.introNote.trim(), db);
      const introBlock = safeIntroNote
        ? `<p style="margin:0 0 16px;padding:12px 14px;background:#faf8f4;border-left:3px solid #8b3a2b;font-size:14px;color:#4e4a44;white-space:pre-wrap;">${escapeHtml(safeIntroNote)}</p>`
        : "";
      const htmlTemplate = `<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:24px;background:#f7f5f0;color:#1f1d1a;font-family:system-ui,-apple-system,sans-serif;line-height:1.75;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e6dfd4;border-radius:10px;padding:28px;">
    <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.12em;color:#8b3a2b;text-transform:uppercase;">${escapeHtml(siteTitle)} · 期刊来信</p>
    <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;">${escapeHtml(subject)}</h1>
    ${introBlock}
    <div style="font-size:14.5px;color:#2b2824;line-height:1.8;">${renderedBody}</div>
    <hr style="border:none;border-top:1px solid #eee8de;margin:24px 0 12px;" />
    <p style="margin:0;font-size:12px;color:#8a8278;">
      访问站点：<a href="${escapeHtml(siteUrl)}" style="color:#8b3a2b;">${escapeHtml(siteUrl)}</a> · 随时可点击 <a href="${unsubscribePlaceholder}" style="color:#8b3a2b;">一键退订</a>。
    </p>
  </div>
</body>
</html>`;
      const textTemplate = [
        subject,
        ...(safeIntroNote ? ["", safeIntroNote] : []),
        "",
        safeMarkdownBody,
        "",
        `访问站点：${siteUrl}`,
        `一键退订：${unsubscribePlaceholder}`,
      ].join("\n");

      return {
        postId: null,
        subject,
        htmlTemplate,
        textTemplate,
      };
    },

    async previewIssue(
      rawInput: BroadcastNewsletterInput,
    ): Promise<NewsletterPreviewResult> {
      const siteUrl = getPublicSiteUrl().replace(/\/+$/, "");
      const composed = await this.composeIssue(
        rawInput,
        `${siteUrl}/api/newsletter/unsubscribe?token=preview`,
      );
      return {
        subject: composed.subject,
        html: composed.htmlTemplate,
        text: composed.textTemplate,
      };
    },

    async sendTestIssue(
      rawInput: SendTestNewsletterInput,
      fetcher: typeof fetch = fetch,
    ): Promise<{ ok: boolean; email: string; subject: string }> {
      const mailConfig = mailerStore.getRuntimeMailConfig();
      if (!mailConfig) {
        throw errors.badRequest(
          "请先在「评论留言 → 高级设置」中启用并配置邮件发送通道。",
        );
      }
      const parsed = sendTestNewsletterInput.parse(rawInput);
      const preview = await this.previewIssue(parsed);
      const subject = `[测试] ${preview.subject}`;
      const ok = await dispatchReplyEmail(
        {
          to: parsed.testEmail,
          subject,
          html: preview.html,
          text: preview.text,
        },
        mailConfig,
        fetcher,
      );
      if (!ok) {
        throw errors.upstream("测试邮件发送失败，请检查邮件通道配置");
      }
      return { ok: true, email: parsed.testEmail, subject };
    },

    async broadcastPost(
      rawInput: BroadcastNewsletterInput,
      fetcher: typeof fetch = fetch,
    ): Promise<NewsletterBroadcastDto> {
      const mailConfig = mailerStore.getRuntimeMailConfig();
      if (!mailConfig) {
        throw errors.badRequest(
          "请先在「评论留言 → 高级设置」中启用并配置邮件发送通道。",
        );
      }

      const composed = await this.composeIssue(rawInput);

      const recipients = db
        .select()
        .from(newsletterSubscriber)
        .where(eq(newsletterSubscriber.status, "active"))
        .all();

      if (recipients.length === 0) {
        throw errors.badRequest("当前尚无已确认的有效订阅者");
      }

      const siteUrl = getPublicSiteUrl().replace(/\/+$/, "");
      let sentCount = 0;
      let failedCount = 0;
      let cursor = 0;
      const CONCURRENCY = 4;

      const worker = async () => {
        while (cursor < recipients.length) {
          const sub = recipients[cursor]!;
          cursor += 1;
          const unsubUrl = `${siteUrl}/api/newsletter/unsubscribe?token=${encodeURIComponent(sub.unsubscribeToken)}`;
          const html = composed.htmlTemplate.replaceAll(
            "__UNSUBSCRIBE_URL__",
            escapeHtml(unsubUrl),
          );
          const text = composed.textTemplate.replaceAll(
            "__UNSUBSCRIBE_URL__",
            unsubUrl,
          );

          const ok = await dispatchReplyEmail(
            { to: sub.email, subject: composed.subject, html, text },
            mailConfig,
            fetcher,
          ).catch(() => false);
          if (ok) sentCount += 1;
          else failedCount += 1;
        }
      };

      await Promise.all(
        Array.from(
          { length: Math.min(CONCURRENCY, Math.max(1, recipients.length)) },
          () => worker(),
        ),
      );

      const record = db
        .insert(newsletterBroadcast)
        .values({
          postId: composed.postId,
          subject: composed.subject,
          recipientCount: recipients.length,
          sentCount,
          failedCount,
          createdAt: new Date(),
        })
        .returning()
        .get()!;
      invalidateDbCache(db, ["newsletter"]);

      return {
        id: record.id,
        postId: record.postId ?? null,
        subject: record.subject,
        recipientCount: record.recipientCount,
        sentCount: record.sentCount,
        failedCount: record.failedCount,
        createdAt: record.createdAt.toISOString(),
      };
    },
  };
}
