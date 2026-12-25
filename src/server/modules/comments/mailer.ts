import "server-only";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { createSecretBox } from "@/server/crypto/secret-box";
import { getDb, type AppDatabase } from "@/server/db/client";
import { comment, commentEmailOptout, siteSetting } from "@/server/db/schema";
import { getAuthSecret, getPublicSiteUrl } from "@/server/env";
import { errors } from "@/server/http/errors";
import { logError } from "@/server/http/logger";
import { getSettingsService } from "@/server/modules/settings";
import type {
  CommentNotificationConfigView,
  UpdateCommentNotificationConfigInput,
} from "./contracts";

const MAILER_SETTINGS_KEY = "private.comments.mailer";
const RESEND_ENDPOINT = "https://api.resend.com/emails";
const MAIL_TIMEOUT_MS = 8_000;

const mailerSecretBox = createSecretBox({
  namespace: "folio-comment-mailer",
  prefix: "enc:v1:",
  label: "评论通知密钥",
});

interface StoredMailerConfig {
  emailEnabled: boolean;
  emailProvider: "resend" | "webhook";
  emailEndpoint: string;
  emailApiKeyEnc: string;
  emailFrom: string;
  emailFromName: string;
  emailReplyTo: string;
  turnstileSecretEnc: string;
}

export function hashNotificationEmail(email: string): string {
  return crypto
    .createHash("sha256")
    .update(email.trim().toLowerCase())
    .digest("hex");
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildUnsubscribeToken(email: string): string {
  const clean = email.trim().toLowerCase();
  const payload = Buffer.from(clean, "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(`folio-comment-unsub:${clean}`)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyUnsubscribeToken(token: string): string | null {
  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  let email = "";
  try {
    email = Buffer.from(parts[0], "base64url").toString("utf8").trim().toLowerCase();
  } catch {
    return null;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;

  const expected = crypto
    .createHmac("sha256", getAuthSecret())
    .update(`folio-comment-unsub:${email}`)
    .digest("base64url");

  const a = Buffer.from(parts[1], "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return email;
}

function parseStoredMailer(raw: unknown): StoredMailerConfig {
  if (!raw || typeof raw !== "object") {
    return {
      emailEnabled: false,
      emailProvider: "resend",
      emailEndpoint: "",
      emailApiKeyEnc: "",
      emailFrom: "",
      emailFromName: "",
      emailReplyTo: "",
      turnstileSecretEnc: "",
    };
  }
  const o = raw as Record<string, unknown>;
  return {
    emailEnabled: Boolean(o.emailEnabled),
    emailProvider: o.emailProvider === "webhook" ? "webhook" : "resend",
    emailEndpoint: typeof o.emailEndpoint === "string" ? o.emailEndpoint : "",
    emailApiKeyEnc: typeof o.emailApiKeyEnc === "string" ? o.emailApiKeyEnc : "",
    emailFrom: typeof o.emailFrom === "string" ? o.emailFrom : "",
    emailFromName: typeof o.emailFromName === "string" ? o.emailFromName : "",
    emailReplyTo: typeof o.emailReplyTo === "string" ? o.emailReplyTo : "",
    turnstileSecretEnc:
      typeof o.turnstileSecretEnc === "string" ? o.turnstileSecretEnc : "",
  };
}

export function createCommentMailerStore(db: AppDatabase) {
  function readStored(): StoredMailerConfig {
    const row = db
      .select()
      .from(siteSetting)
      .where(eq(siteSetting.key, MAILER_SETTINGS_KEY))
      .get();
    if (!row) return parseStoredMailer(null);
    if (typeof row.valueJson === "string") {
      try {
        return parseStoredMailer(JSON.parse(row.valueJson));
      } catch {
        return parseStoredMailer(null);
      }
    }
    return parseStoredMailer(row.valueJson);
  }

  function writeStored(next: StoredMailerConfig): void {
    const now = new Date();
    db.insert(siteSetting)
      .values({ key: MAILER_SETTINGS_KEY, valueJson: next, updatedAt: now })
      .onConflictDoUpdate({
        target: siteSetting.key,
        set: { valueJson: next, updatedAt: now },
      })
      .run();
  }

  return {
    getView(): CommentNotificationConfigView {
      const stored = readStored();
      return {
        emailEnabled: stored.emailEnabled,
        emailProvider: stored.emailProvider,
        emailEndpoint: stored.emailEndpoint,
        emailApiKeyConfigured: Boolean(
          stored.emailApiKeyEnc || process.env.RESEND_API_KEY?.trim(),
        ),
        emailFrom: stored.emailFrom || process.env.MAIL_FROM?.trim() || "",
        emailFromName: stored.emailFromName,
        emailReplyTo: stored.emailReplyTo,
        turnstileSecretConfigured: Boolean(
          stored.turnstileSecretEnc || process.env.TURNSTILE_SECRET_KEY?.trim(),
        ),
      };
    },

    update(
      input: UpdateCommentNotificationConfigInput,
    ): CommentNotificationConfigView {
      const prev = readStored();
      if (input.emailEndpoint.trim()) {
        let parsed: URL;
        try {
          parsed = new URL(input.emailEndpoint.trim());
        } catch {
          throw errors.validation("邮件发送 Endpoint 格式无效");
        }
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          throw errors.validation("邮件发送 Endpoint 必须是 http(s):// 地址");
        }
      }

      const emailApiKeyEnc = input.emailApiKey?.trim()
        ? mailerSecretBox.encrypt(input.emailApiKey.trim())
        : prev.emailApiKeyEnc;
      const turnstileSecretEnc = input.clearTurnstileSecret
        ? ""
        : input.turnstileSecretKey?.trim()
          ? mailerSecretBox.encrypt(input.turnstileSecretKey.trim())
          : prev.turnstileSecretEnc;

      writeStored({
        emailEnabled: input.emailEnabled,
        emailProvider: input.emailProvider,
        emailEndpoint: input.emailEndpoint.trim(),
        emailApiKeyEnc,
        emailFrom: input.emailFrom.trim(),
        emailFromName: input.emailFromName.trim(),
        emailReplyTo: input.emailReplyTo.trim(),
        turnstileSecretEnc,
      });
      return this.getView();
    },

    getRuntimeTurnstileSecret(): string | null {
      const stored = readStored();
      if (stored.turnstileSecretEnc) {
        try {
          return mailerSecretBox.decrypt(stored.turnstileSecretEnc);
        } catch {
          return process.env.TURNSTILE_SECRET_KEY?.trim() || null;
        }
      }
      return process.env.TURNSTILE_SECRET_KEY?.trim() || null;
    },

    getRuntimeMailConfig(): {
      provider: "resend" | "webhook";
      endpoint: string;
      apiKey: string;
      from: string;
      replyTo?: string;
    } | null {
      const stored = readStored();
      if (!stored.emailEnabled) return null;
      let apiKey = "";
      if (stored.emailApiKeyEnc) {
        try {
          apiKey = mailerSecretBox.decrypt(stored.emailApiKeyEnc);
        } catch {
          return null;
        }
      } else {
        apiKey = process.env.RESEND_API_KEY?.trim() || "";
      }
      const fromEmail = stored.emailFrom || process.env.MAIL_FROM?.trim() || "";
      if (!apiKey || !fromEmail) return null;

      const endpoint =
        stored.emailProvider === "webhook"
          ? stored.emailEndpoint
          : stored.emailEndpoint || RESEND_ENDPOINT;
      if (!endpoint) return null;

      const cleanFromName = stored.emailFromName
        .replace(/[\r\n<>"]/g, " ")
        .trim();
      const from = cleanFromName
        ? `${cleanFromName} <${fromEmail}>`
        : fromEmail;

      return {
        provider: stored.emailProvider,
        endpoint,
        apiKey,
        from,
        replyTo: stored.emailReplyTo || undefined,
      };
    },

    isOptedOut(email: string): boolean {
      const hash = hashNotificationEmail(email);
      const found = db
        .select({ emailHash: commentEmailOptout.emailHash })
        .from(commentEmailOptout)
        .where(eq(commentEmailOptout.emailHash, hash))
        .get();
      return Boolean(found);
    },

    optOut(email: string): void {
      const hash = hashNotificationEmail(email);
      db.insert(commentEmailOptout)
        .values({ emailHash: hash, createdAt: new Date() })
        .onConflictDoNothing()
        .run();
    },
  };
}

export async function dispatchReplyEmail(
  mail: {
    to: string;
    subject: string;
    html: string;
    text: string;
  },
  config: {
    provider: "resend" | "webhook";
    endpoint: string;
    apiKey: string;
    from: string;
    replyTo?: string;
  },
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Reply email request timed out")),
    MAIL_TIMEOUT_MS,
  );
  try {
    const body =
      config.provider === "resend"
        ? {
            from: config.from,
            to: [mail.to],
            subject: mail.subject,
            html: mail.html,
            text: mail.text,
            ...(config.replyTo ? { reply_to: config.replyTo } : {}),
          }
        : {
            from: config.from,
            to: mail.to,
            subject: mail.subject,
            html: mail.html,
            text: mail.text,
            ...(config.replyTo ? { replyTo: config.replyTo } : {}),
          };

    const res = await fetcher(config.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json; charset=utf-8",
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: controller.signal,
    });
    await res.body?.cancel().catch(() => {});
    return res.ok;
  } finally {
    clearTimeout(timer);
  }
}

export function notifyCommentReplyEmailAsync(
  replyCommentId: number,
  parentCommentId: number,
): void {
  void (async () => {
    try {
      const db = getDb();
      const store = createCommentMailerStore(db);
      const mailConfig = store.getRuntimeMailConfig();
      if (!mailConfig) return;

      const replyRow = db
        .select()
        .from(comment)
        .where(eq(comment.id, replyCommentId))
        .get();
      const parentRow = db
        .select()
        .from(comment)
        .where(eq(comment.id, parentCommentId))
        .get();
      if (!replyRow || !parentRow) return;
      if (replyRow.status !== "approved") return;

      const recipientEmail = parentRow.authorEmail.trim().toLowerCase();
      if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
        return;
      }
      if (
        replyRow.authorEmail.trim().toLowerCase() === recipientEmail &&
        !replyRow.isAdmin
      ) {
        return;
      }
      if (store.isOptedOut(recipientEmail)) return;

      const { getCommentsService } = await import("./index");
      const siteUrl = getPublicSiteUrl();
      const siteTitle = getSettingsService().getPublic().title || "Folio";
      const payload = getCommentsService().buildNotificationPayload(
        replyRow.id,
        siteUrl,
        { allowAdmin: true },
      );
      const targetUrl = payload?.comment.target.url || `${siteUrl}/guestbook`;
      const targetTitle = payload?.comment.target.title || siteTitle;
      const unsubUrl = `${siteUrl}/api/comments/unsubscribe?token=${encodeURIComponent(buildUnsubscribeToken(recipientEmail))}`;

      const subject = `[${siteTitle}] ${replyRow.authorName} 回复了你的评论`;
      const text = [
        `${parentRow.authorName}，你好：`,
        ``,
        `${replyRow.authorName} 在「${targetTitle}」回复了你的留言：`,
        ``,
        `> ${replyRow.content}`,
        ``,
        `查看完整对话：${targetUrl}`,
        ``,
        `如不想再接收此类回复提醒，可点击一键退订：${unsubUrl}`,
      ].join("\n");

      const html = `<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:24px;background:#f7f5f0;color:#1f1d1a;font-family:system-ui,-apple-system,sans-serif;line-height:1.7;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e6dfd4;border-radius:10px;padding:24px;">
    <p style="margin:0 0 12px;font-size:12px;letter-spacing:0.12em;color:#8b3a2b;text-transform:uppercase;">${escapeHtml(siteTitle)}</p>
    <h2 style="margin:0 0 14px;font-size:18px;">${escapeHtml(replyRow.authorName)} 回复了你的评论</h2>
    <p style="margin:0 0 10px;color:#5c564e;font-size:14px;">所在页面：<strong>${escapeHtml(targetTitle)}</strong></p>
    <blockquote style="margin:14px 0;padding:12px 16px;background:#faf8f5;border-left:3px solid #8b3a2b;color:#1f1d1a;white-space:pre-wrap;">${escapeHtml(replyRow.content)}</blockquote>
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(targetUrl)}" style="display:inline-block;padding:9px 16px;background:#1f1d1a;color:#faf8f5;text-decoration:none;border-radius:6px;font-size:14px;">查看回复并继续交流</a>
    </p>
    <hr style="border:none;border-top:1px solid #eee8de;margin:22px 0 12px;" />
    <p style="margin:0;font-size:12px;color:#8a8278;">
      如不再希望收到评论回复提醒，请点击 <a href="${escapeHtml(unsubUrl)}" style="color:#8b3a2b;">一键退订</a>。
    </p>
  </div>
</body>
</html>`;

      const delivered = await dispatchReplyEmail(
        { to: recipientEmail, subject, html, text },
        mailConfig,
      );
      if (!delivered) {
        logError("Failed to deliver comment reply email", "HTTP non-2xx", {
          replyCommentId,
          parentCommentId,
        });
      }
    } catch (err) {
      logError("Unexpected error while sending comment reply email", err, {
        replyCommentId,
        parentCommentId,
      });
    }
  })();
}
