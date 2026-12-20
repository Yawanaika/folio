import crypto from "node:crypto";

export interface OpsAlertPayload {
  level: "info" | "warn" | "error";
  title: string;
  message: string;
  details?: Record<string, unknown>;
}

const ALERT_TIMEOUT_MS = 8_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Ops alert timed out")),
    ALERT_TIMEOUT_MS,
  );
  try {
    return await fetcher(url, {
      ...init,
      redirect: "error",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function sendOpsAlert(
  payload: OpsAlertPayload,
  envSource: Record<string, string | undefined> = process.env,
  fetcher: typeof fetch = fetch,
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;

  const tgToken = envSource.TELEGRAM_ALERT_BOT_TOKEN?.trim() || "";
  const tgChatId = envSource.TELEGRAM_ALERT_CHAT_ID?.trim() || "";
  const webhookUrl = envSource.ALERT_WEBHOOK_URL?.trim() || "";
  const webhookSecret = envSource.ALERT_WEBHOOK_SECRET?.trim() || "";

  const levelPrefix =
    payload.level === "error"
      ? "[ERROR]"
      : payload.level === "warn"
        ? "[WARN]"
        : "[INFO]";

  if (tgToken && tgChatId) {
    const lines = [`${levelPrefix} ${payload.title}`, payload.message];
    if (payload.details && Object.keys(payload.details).length > 0) {
      lines.push(JSON.stringify(payload.details, null, 2).slice(0, 1200));
    }
    try {
      const res = await fetchWithTimeout(
        `https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`,
        {
          method: "POST",
          headers: { "content-type": "application/json; charset=utf-8" },
          body: JSON.stringify({
            chat_id: tgChatId,
            text: lines.join("\n\n").slice(0, 4000),
            disable_web_page_preview: true,
          }),
        },
        fetcher,
      );
      if (res.ok) sent += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
  }

  if (webhookUrl) {
    const body = JSON.stringify({
      source: "folio-ops",
      timestamp: new Date().toISOString(),
      ...payload,
    });
    const headers: Record<string, string> = {
      "content-type": "application/json; charset=utf-8",
    };
    if (webhookSecret) {
      const ts = Math.floor(Date.now() / 1000);
      const sig = crypto
        .createHmac("sha256", webhookSecret)
        .update(`${ts}.${body}`)
        .digest("hex");
      headers["x-folio-timestamp"] = String(ts);
      headers["x-folio-signature"] = `sha256=${sig}`;
    }
    try {
      const res = await fetchWithTimeout(
        webhookUrl,
        { method: "POST", headers, body },
        fetcher,
      );
      if (res.ok) sent += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
  }

  return { sent, failed };
}
