import { requireAdminSession } from "@/server/auth/guard";
import { getDb } from "@/server/db/client";
import { getPublicSiteUrl } from "@/server/env";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  createCommentMailerStore,
  sendEmailWithDiagnostic,
  testCommentNotificationEmailInput,
} from "@/server/modules/comments";
import { createSettingsService } from "@/server/modules/settings/service";

export const dynamic = "force-dynamic";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const PROVIDER_LABELS = {
  resend: "Resend API",
  smtp: "SMTP",
  webhook: "自定义邮件网关 Webhook",
} as const;

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.adminTest);
      await requireAdminSession();

      const input = await parseJsonBody(
        request,
        testCommentNotificationEmailInput,
      );

      const db = getDb();
      const mailConfig = createCommentMailerStore(db).getRuntimeMailConfig();
      if (!mailConfig) {
        throw errors.badRequest(
          "邮件发送通道尚未启用或配置不完整，请先勾选开启开关、填全必填项并点击保存后再测试。",
        );
      }

      const siteTitle = createSettingsService(db).getPublic().title || "Folio";
      const siteUrl = getPublicSiteUrl();
      const sentAt = new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai",
        dateStyle: "medium",
        timeStyle: "medium",
        hour12: false,
      }).format(new Date());
      const providerLabel = PROVIDER_LABELS[mailConfig.provider];

      const subject = `[${siteTitle}] 邮件发送通道连通性测试`;
      const text = [
        `你好：`,
        ``,
        `这是一封来自「${siteTitle}」的测试邮件，用于验证当前邮件发送通道配置是否正常。`,
        ``,
        `发送通道：${providerLabel}`,
        `站点地址：${siteUrl}`,
        `发送时间（北京时间）：${sentAt}`,
        ``,
        `如果你收到了这封邮件，说明评论回复通知与邮件订阅（Newsletter）发信通道均已就绪。`,
      ].join("\n");

      const html = `<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:24px;background:#f7f5f0;color:#1f1d1a;font-family:system-ui,-apple-system,sans-serif;line-height:1.7;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e6dfd4;border-radius:10px;padding:24px;">
    <p style="margin:0 0 10px;font-size:12px;letter-spacing:0.12em;color:#8b3a2b;text-transform:uppercase;">${escapeHtml(siteTitle)}</p>
    <h2 style="margin:0 0 12px;font-size:18px;">邮件发送通道测试成功</h2>
    <p style="margin:0 0 14px;font-size:14px;color:#4e4a44;">这是一封来自管理后台的测试邮件。收到此信即表示评论回复通知与邮件订阅（Newsletter）通道均已打通。</p>
    <ul style="margin:0 0 16px;padding-left:18px;font-size:13px;color:#5c564e;">
      <li>发送通道：${escapeHtml(providerLabel)}</li>
      <li>站点地址：${escapeHtml(siteUrl)}</li>
      <li>发送时间（北京时间）：${escapeHtml(sentAt)}</li>
    </ul>
  </div>
</body>
</html>`;

      const result = await sendEmailWithDiagnostic(
        { to: input.to, subject, html, text },
        mailConfig,
      );
      if (!result.ok) {
        throw errors.upstream(result.error);
      }

      return {
        ok: true,
        provider: mailConfig.provider,
        to: input.to,
      };
    },
    { request },
  );
}
