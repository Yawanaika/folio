import { getDb } from "@/server/db/client";
import {
  createCommentMailerStore,
  verifyUnsubscribeToken,
} from "@/server/modules/comments";
import { env } from "@/server/env";

export const dynamic = "force-dynamic";

function renderHtml(title: string, body: string, status = 200): Response {
  const html = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${title}</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#faf8f5;color:#1f1d1a;font-family:system-ui,-apple-system,sans-serif;">
  <main style="max-width:440px;background:#fff;border:1px solid #e6dfd4;border-radius:10px;padding:28px;text-align:center;">
    <h1 style="margin:0 0 12px;font-size:20px;">${title}</h1>
    <p style="margin:0 0 20px;color:#5c564e;line-height:1.7;">${body}</p>
    <a href="/" style="display:inline-block;padding:8px 16px;background:#1f1d1a;color:#faf8f5;text-decoration:none;border-radius:6px;font-size:14px;">返回首页</a>
  </main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const email = verifyUnsubscribeToken(token);
  if (!email) {
    return renderHtml(
      "退订链接无效",
      "该退订链接无效或已损坏，请检查邮件中的原始链接。",
      400,
    );
  }
  if (env.SITE_READ_ONLY) {
    return renderHtml(
      "站点维护中",
      "站点当前处于只读维护模式，请稍后重试退订操作。",
      503,
    );
  }
  createCommentMailerStore(getDb()).optOut(email);
  return renderHtml(
    "已成功退订评论回复提醒",
    "后续该邮箱将不再收到本站的评论回复邮件通知。",
    200,
  );
}
