import "server-only";
import { errors } from "@/server/http/errors";

const TURNSTILE_VERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 6_000;

export async function verifyTurnstileToken(
  params: {
    secretKey: string;
    token: string;
    remoteIp?: string;
  },
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!params.token.trim()) {
    throw errors.validation("请先完成人机验证后再提交评论");
  }

  const form = new URLSearchParams({
    secret: params.secretKey,
    response: params.token.trim(),
  });
  if (params.remoteIp && params.remoteIp !== "unknown") {
    form.set("remoteip", params.remoteIp);
  }

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Turnstile verification timed out")),
    TIMEOUT_MS,
  );
  try {
    const response = await fetcher(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw errors.upstream(`人机验证服务异常 (HTTP ${response.status})`);
    }
    const data = (await response.json()) as {
      success?: boolean;
      "error-codes"?: string[];
    };
    if (!data.success) {
      throw errors.validation("人机验证未通过，请刷新后重试");
    }
  } catch (err) {
    if (err instanceof Error && err.name === "AppError") {
      throw err;
    }
    if (
      err &&
      typeof err === "object" &&
      "status" in err &&
      typeof (err as { status?: unknown }).status === "number"
    ) {
      throw err;
    }
    throw errors.upstream("人机验证请求失败，请稍后重试");
  } finally {
    clearTimeout(timer);
  }
}
