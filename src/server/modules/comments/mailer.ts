import "server-only";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { acknowledgeDbWrite } from "@/server/cache/runtime-cache";
import { createSecretBox } from "@/server/crypto/secret-box";
import { getDb, type AppDatabase } from "@/server/db/client";
import { comment, commentEmailOptout, siteSetting } from "@/server/db/schema";
import { getAuthSecret, getPublicSiteUrl } from "@/server/env";
import { errors } from "@/server/http/errors";
import { logError } from "@/server/http/logger";
import { createSettingsService } from "@/server/modules/settings/service";
import { sendPinnedHttpRequest } from "@/server/storage/pinned-http";
import {
  assertPublicHostSync,
  type PublicHostResolver,
} from "@/server/storage/public-ip";
import type {
  CommentNotificationConfigView,
  EmailProvider,
  SmtpSecurityMode,
  UpdateCommentNotificationConfigInput,
} from "./contracts";
import {
  extractBareEmail,
  sendSmtpMail,
  SmtpError,
  validateSmtpHost,
} from "./smtp-client";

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
  emailProvider: EmailProvider;
  emailEndpoint: string;
  emailApiKeyEnc: string;
  emailFrom: string;
  emailFromName: string;
  emailReplyTo: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: SmtpSecurityMode;
  smtpUser: string;
  turnstileSecretEnc: string;
}

export type RuntimeMailConfig =
  | {
      provider: "resend" | "webhook";
      endpoint: string;
      apiKey: string;
      from: string;
      replyTo?: string;
    }
  | {
      provider: "smtp";
      host: string;
      port: number;
      security: SmtpSecurityMode;
      username: string;
      password: string;
      from: string;
      fromAddress: string;
      fromName: string;
      replyTo?: string;
    };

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

function parseProvider(raw: unknown): EmailProvider {
  if (raw === "webhook" || raw === "smtp") return raw;
  return "resend";
}

function parseSmtpSecurity(raw: unknown): SmtpSecurityMode {
  if (raw === "tls" || raw === "none") return raw;
  return "starttls";
}

function parseSmtpPort(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
  return 587;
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
      smtpHost: "",
      smtpPort: 587,
      smtpSecurity: "starttls",
      smtpUser: "",
      turnstileSecretEnc: "",
    };
  }
  const o = raw as Record<string, unknown>;
  return {
    emailEnabled: Boolean(o.emailEnabled),
    emailProvider: parseProvider(o.emailProvider),
    emailEndpoint: typeof o.emailEndpoint === "string" ? o.emailEndpoint : "",
    emailApiKeyEnc: typeof o.emailApiKeyEnc === "string" ? o.emailApiKeyEnc : "",
    emailFrom: typeof o.emailFrom === "string" ? o.emailFrom : "",
    emailFromName: typeof o.emailFromName === "string" ? o.emailFromName : "",
    emailReplyTo: typeof o.emailReplyTo === "string" ? o.emailReplyTo : "",
    smtpHost: typeof o.smtpHost === "string" ? o.smtpHost : "",
    smtpPort: parseSmtpPort(o.smtpPort),
    smtpSecurity: parseSmtpSecurity(o.smtpSecurity),
    smtpUser: typeof o.smtpUser === "string" ? o.smtpUser : "",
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
      const envSecret =
        stored.emailProvider === "smtp"
          ? process.env.SMTP_PASS?.trim()
          : process.env.RESEND_API_KEY?.trim();
      return {
        emailEnabled: stored.emailEnabled,
        emailProvider: stored.emailProvider,
        emailEndpoint: stored.emailEndpoint,
        emailApiKeyConfigured: Boolean(stored.emailApiKeyEnc || envSecret),
        emailFrom: stored.emailFrom || process.env.MAIL_FROM?.trim() || "",
        emailFromName: stored.emailFromName,
        emailReplyTo: stored.emailReplyTo,
        smtpHost: stored.smtpHost || process.env.SMTP_HOST?.trim() || "",
        smtpPort: stored.smtpHost
          ? stored.smtpPort
          : parseSmtpPort(process.env.SMTP_PORT),
        smtpSecurity: stored.smtpHost
          ? stored.smtpSecurity
          : parseSmtpSecurity(process.env.SMTP_SECURITY),
        smtpUser: stored.smtpUser || process.env.SMTP_USER?.trim() || "",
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
        try {
          assertPublicHostSync(parsed.hostname, "邮件发送 Endpoint");
        } catch (err) {
          throw errors.validation(
            err instanceof Error ? err.message : "邮件发送 Endpoint 不可为内网地址",
          );
        }
      }

      const nextSmtpHost =
        input.smtpHost !== undefined ? input.smtpHost.trim() : prev.smtpHost;
      const nextSmtpPort =
        input.smtpPort !== undefined ? input.smtpPort : prev.smtpPort;
      const nextSmtpSecurity =
        input.smtpSecurity !== undefined ? input.smtpSecurity : prev.smtpSecurity;
      const nextSmtpUser =
        input.smtpUser !== undefined ? input.smtpUser.trim() : prev.smtpUser;

      if (nextSmtpHost) {
        try {
          validateSmtpHost(nextSmtpHost);
          assertPublicHostSync(nextSmtpHost, "SMTP 主机");
        } catch (err) {
          throw errors.validation(
            err instanceof Error ? err.message : "SMTP 主机格式无效",
          );
        }
      }
      if (/[\r\n\0]/.test(nextSmtpUser)) {
        throw errors.validation("SMTP 用户名包含非法字符");
      }
      if (input.emailFrom.trim()) {
        try {
          extractBareEmail(input.emailFrom);
        } catch {
          throw errors.validation("发件人邮箱格式无效");
        }
      }
      if (input.emailReplyTo.trim()) {
        try {
          extractBareEmail(input.emailReplyTo);
        } catch {
          throw errors.validation("Reply-To 邮箱格式无效");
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
        smtpHost: nextSmtpHost,
        smtpPort: parseSmtpPort(nextSmtpPort),
        smtpSecurity: parseSmtpSecurity(nextSmtpSecurity),
        smtpUser: nextSmtpUser,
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

    getRuntimeMailConfig(): RuntimeMailConfig | null {
      const stored = readStored();
      if (!stored.emailEnabled) return null;

      const fromEmail = stored.emailFrom || process.env.MAIL_FROM?.trim() || "";
      if (!fromEmail) return null;

      const cleanFromName = stored.emailFromName
        .replace(/[\r\n<>"]/g, " ")
        .trim();
      const from = cleanFromName
        ? `${cleanFromName} <${fromEmail}>`
        : fromEmail;

      if (stored.emailProvider === "smtp") {
        const host = stored.smtpHost || process.env.SMTP_HOST?.trim() || "";
        if (!host) return null;
        const port = stored.smtpHost
          ? stored.smtpPort
          : parseSmtpPort(process.env.SMTP_PORT);
        const security = stored.smtpHost
          ? stored.smtpSecurity
          : parseSmtpSecurity(process.env.SMTP_SECURITY);
        const username = stored.smtpUser || process.env.SMTP_USER?.trim() || "";
        let password = "";
        if (stored.emailApiKeyEnc) {
          try {
            password = mailerSecretBox.decrypt(stored.emailApiKeyEnc);
          } catch {
            return null;
          }
        } else {
          password = process.env.SMTP_PASS?.trim() || "";
        }
        // Require credentials unless explicitly configured for unauthenticated LAN relay
        if (security !== "none" && (!username || !password)) {
          return null;
        }
        if ((username && !password) || (!username && password)) {
          return null;
        }

        return {
          provider: "smtp",
          host,
          port,
          security,
          username,
          password,
          from,
          fromAddress: fromEmail,
          fromName: cleanFromName,
          replyTo: stored.emailReplyTo || undefined,
        };
      }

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
      if (!apiKey) return null;

      const endpoint =
        stored.emailProvider === "webhook"
          ? stored.emailEndpoint
          : stored.emailEndpoint || RESEND_ENDPOINT;
      if (!endpoint) return null;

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
      acknowledgeDbWrite(db);
    },
  };
}

export async function sendEmailWithDiagnostic(
  mail: {
    to: string;
    subject: string;
    html: string;
    text: string;
  },
  config: RuntimeMailConfig,
  fetcher: typeof fetch = fetch,
  options?: { resolveHost?: PublicHostResolver },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (config.provider === "smtp") {
    try {
      await sendSmtpMail({
        host: config.host,
        port: config.port,
        security: config.security,
        username: config.username,
        password: config.password,
        fromAddress: config.fromAddress,
        fromName: config.fromName,
        to: mail.to,
        replyTo: config.replyTo,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        resolveHost: options?.resolveHost,
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof SmtpError ? err.message : "SMTP 发信失败";
      return { ok: false, error: msg };
    }
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(config.endpoint);
  } catch {
    return { ok: false, error: "邮件发送接口 URL 无效" };
  }
  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    return { ok: false, error: "邮件发送接口仅支持 HTTP(S) 协议" };
  }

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

    const res = await sendPinnedHttpRequest({
      url: parsedUrl,
      method: "POST",
      headers: {
        "content-type": "application/json; charset=utf-8",
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      timeoutMs: MAIL_TIMEOUT_MS,
      maxResponseBytes: 16 * 1024,
      maxErrorBytes: 16 * 1024,
      fetcher,
      resolveHost: options?.resolveHost,
      label: "邮件发送接口",
    });
    if (res.ok) {
      return { ok: true };
    }
    logError("Mail provider returned non-2xx status", `HTTP ${res.status}`, {
      provider: config.provider,
      status: res.status,
    });
    return {
      ok: false,
      error: `邮件接口返回 HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "邮件接口请求失败",
    };
  }
}

export async function dispatchReplyEmail(
  mail: {
    to: string;
    subject: string;
    html: string;
    text: string;
  },
  config: RuntimeMailConfig,
  fetcher: typeof fetch = fetch,
  options?: { resolveHost?: PublicHostResolver },
): Promise<boolean> {
  const result = await sendEmailWithDiagnostic(mail, config, fetcher, options);
  if (!result.ok) {
    logError("Failed to dispatch email", result.error, {
      provider: config.provider,
    });
    return false;
  }
  return true;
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
      const siteTitle = createSettingsService(db).getPublic().title || "Folio";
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
