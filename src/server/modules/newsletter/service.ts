import "server-only";
import crypto from "node:crypto";
import { count, desc, eq } from "drizzle-orm";
import { invalidateDbCache } from "@/server/cache/runtime-cache";
import type { AppDatabase } from "@/server/db/client";
import {
  newsletterBroadcast,
  newsletterSubscriber,
  post,
} from "@/server/db/schema";
import { getPublicSiteUrl } from "@/server/env";
import { errors } from "@/server/http/errors";
import {
  createCommentMailerStore,
  dispatchReplyEmail,
} from "@/server/modules/comments/mailer";
import { createSettingsService } from "@/server/modules/settings/service";
import type {
  BroadcastNewsletterInput,
  NewsletterAdminOverview,
  NewsletterBroadcastDto,
  SubscribeNewsletterInput,
} from "./contracts";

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
        .where(eq(newsletterSubscriber.confirmTokenHash, hashed))
        .get();
      if (!row) return { ok: false };
      const now = new Date();
      db.update(newsletterSubscriber)
        .set({
          status: "active",
          confirmTokenHash: "",
          confirmedAt: now,
          unsubscribedAt: null,
          updatedAt: now,
        })
        .where(eq(newsletterSubscriber.id, row.id))
        .run();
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

    async broadcastPost(
      input: BroadcastNewsletterInput,
      fetcher: typeof fetch = fetch,
    ): Promise<NewsletterBroadcastDto> {
      const mailConfig = mailerStore.getRuntimeMailConfig();
      if (!mailConfig) {
        throw errors.badRequest(
          "请先在「评论留言 → 高级设置」中启用并配置邮件发送通道。",
        );
      }

      const targetPost = db
        .select()
        .from(post)
        .where(eq(post.id, input.postId))
        .get();
      if (!targetPost || targetPost.status !== "published") {
        throw errors.notFound("仅支持推送已发布的文章或笔记");
      }
      if (targetPost.visibility !== "public") {
        throw errors.validation("加密或仅登录可见的文章不可直接群发邮件");
      }

      const recipients = db
        .select()
        .from(newsletterSubscriber)
        .where(eq(newsletterSubscriber.status, "active"))
        .all();

      if (recipients.length === 0) {
        throw errors.badRequest("当前尚无已确认的有效订阅者");
      }

      const siteUrl = getPublicSiteUrl();
      const siteTitle = settingsService.getPublic().title || "Folio";
      const postPath =
        targetPost.kind === "note"
          ? `/notes/${targetPost.slug}`
          : targetPost.kind === "page"
            ? `/${targetPost.slug}`
            : `/posts/${targetPost.slug}`;
      const articleUrl = `${siteUrl}${postPath}`;
      const subject =
        input.customSubject.trim() || `[${siteTitle}] 新文发布：${targetPost.title}`;
      const summary =
        targetPost.summary.trim() ||
        targetPost.content
          .replace(/[#>*`[\]()!]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 220);

      let sentCount = 0;
      let failedCount = 0;
      let cursor = 0;
      const CONCURRENCY = 4;

      const worker = async () => {
        while (cursor < recipients.length) {
          const sub = recipients[cursor]!;
          cursor += 1;
          const unsubUrl = `${siteUrl}/api/newsletter/unsubscribe?token=${encodeURIComponent(sub.unsubscribeToken)}`;
          const introBlock = input.introNote.trim()
            ? `<p style="margin:0 0 14px;font-size:14px;color:#4e4a44;white-space:pre-wrap;">${escapeHtml(input.introNote.trim())}</p>`
            : "";
          const html = `<!doctype html>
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
      你收到这封邮件是因为曾订阅「${escapeHtml(siteTitle)}」。随时可点击 <a href="${escapeHtml(unsubUrl)}" style="color:#8b3a2b;">一键退订</a>。
    </p>
  </div>
</body>
</html>`;
          const text = [
            `【${siteTitle}】${targetPost.title}`,
            ...(input.introNote.trim() ? ["", input.introNote.trim()] : []),
            ...(summary ? ["", summary] : []),
            "",
            `阅读全文：${articleUrl}`,
            "",
            `一键退订：${unsubUrl}`,
          ].join("\n");

          const ok = await dispatchReplyEmail(
            { to: sub.email, subject, html, text },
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
          postId: targetPost.id,
          subject,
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
