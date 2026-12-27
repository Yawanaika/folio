import { NextResponse } from "next/server";
import { env } from "@/server/env";
import { AppError } from "@/server/http/errors";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getNewsletterService } from "@/server/modules/newsletter";

export const dynamic = "force-dynamic";

function renderStatusHtml(
  title: string,
  message: string,
  status = 200,
  extraHeaders?: Record<string, string>,
): NextResponse {
  const html = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${title}</title></head>
<body style="margin:0;padding:48px 20px;background:#f7f4ee;color:#1c1b19;font-family:system-ui,-apple-system,sans-serif;line-height:1.7;">
  <main style="max-width:480px;margin:0 auto;background:#faf8f3;border:1px solid rgba(28,27,25,0.12);border-radius:8px;padding:28px;">
    <h1 style="margin:0 0 12px;font-size:20px;">${title}</h1>
    <p style="margin:0 0 20px;color:#4e4a44;font-size:14px;">${message}</p>
    <a href="/" style="display:inline-block;padding:8px 16px;background:#1c1b19;color:#f7f4ee;text-decoration:none;border-radius:4px;font-size:14px;">返回首页</a>
  </main>
</body>
</html>`;
  return new NextResponse(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export async function GET(request: Request) {
  try {
    enforceRateLimit(request, rateLimits.comment);
  } catch (err) {
    const retryAfterMs =
      err instanceof AppError &&
      err.details &&
      typeof err.details === "object" &&
      "retryAfterMs" in err.details &&
      typeof (err.details as { retryAfterMs?: unknown }).retryAfterMs ===
        "number"
        ? (err.details as { retryAfterMs: number }).retryAfterMs
        : undefined;
    const retryAfter =
      retryAfterMs !== undefined
        ? { "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1000))) }
        : undefined;
    return renderStatusHtml(
      "请求过于频繁",
      "操作过于频繁，请稍后再试。",
      429,
      retryAfter,
    );
  }

  if (env.SITE_READ_ONLY) {
    return renderStatusHtml(
      "站点维护中",
      "站点当前处于只读维护模式，请稍后重试退订操作。",
      503,
    );
  }

  const token = new URL(request.url).searchParams.get("token") ?? "";
  const result = getNewsletterService().unsubscribe(token);
  if (!result.ok) {
    return renderStatusHtml("退订链接无效", "未找到对应的订阅记录。", 400);
  }
  return renderStatusHtml(
    "已成功退订",
    "你已退订本站的新文章邮件推送，之后不会再收到群发邮件。",
    200,
  );
}
