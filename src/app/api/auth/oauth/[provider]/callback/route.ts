import { z } from "zod";
import { OAUTH_STATE_COOKIE } from "@/server/auth/constants";
import {
  buildAdminCookieHeader,
  buildOAuthCookieHeader,
  clearOAuthStateCookieHeader,
  readCookieFromRequest,
} from "@/server/auth/cookies";
import { getAdminSession } from "@/server/auth/guard";
import { verifyOAuthStateToken } from "@/server/auth/session";
import { getPublicSiteUrl } from "@/server/env";
import { parseJsonBody } from "@/server/http/body";
import { AppError, errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  getOAuthService,
  oauthLoginIntentSchema,
  oauthProviderSchema,
  sanitizeReturnTo,
  telegramAuthPayloadSchema,
} from "@/server/modules/oauth";

export const dynamic = "force-dynamic";

const telegramPostBodySchema = z.object({
  payload: telegramAuthPayloadSchema,
  intent: oauthLoginIntentSchema.default("visitor"),
  returnTo: z.string().max(512).optional().default("/"),
});

function buildRedirectUrl(pathOrRelative: string, query?: Record<string, string>): string {
  const base = getPublicSiteUrl();
  const safePath = sanitizeReturnTo(pathOrRelative, "/");
  const target = new URL(safePath, `${base}/`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v) target.searchParams.set(k, v);
    }
  }
  return target.toString();
}

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider: rawProvider } = await context.params;
  const parsedProvider = oauthProviderSchema.safeParse(rawProvider);
  if (!parsedProvider.success) {
    return Response.redirect(
      buildRedirectUrl("/", { oauth_error: "不支持的第三方登录平台" }),
      302,
    );
  }
  const provider = parsedProvider.data;
  const url = new URL(request.url);
  const stateCookie = readCookieFromRequest(request, OAUTH_STATE_COOKIE);
  const statePreview = stateCookie
    ? await verifyOAuthStateToken(stateCookie)
    : null;
  const fallbackTarget =
    statePreview?.intent === "admin"
      ? "/admin/login"
      : statePreview?.intent === "bind_admin"
        ? "/admin/settings"
        : statePreview?.returnTo || "/";

  const redirectWithError = (message: string) => {
    const headers = new Headers({
      Location: buildRedirectUrl(fallbackTarget, { oauth_error: message }),
      "Cache-Control": "no-store",
    });
    headers.append("Set-Cookie", clearOAuthStateCookieHeader());
    return new Response(null, { status: 302, headers });
  };

  try {
    enforceRateLimit(request, rateLimits.login);

    if (provider === "telegram") {
      const intentParam = oauthLoginIntentSchema.safeParse(
        url.searchParams.get("intent") ?? "visitor",
      );
      const intent = intentParam.success ? intentParam.data : "visitor";
      const returnTo = sanitizeReturnTo(
        url.searchParams.get("returnTo"),
        intent === "admin"
          ? "/admin"
          : intent === "bind_admin"
            ? "/admin/settings#oauth"
            : "/",
      );
      const admin = await getAdminSession();
      const outcome = await getOAuthService().completeTelegramAuth({
        payload: telegramAuthPayloadSchema.parse({
          id: url.searchParams.get("id") ?? "",
          first_name: url.searchParams.get("first_name") ?? "",
          last_name: url.searchParams.get("last_name") ?? "",
          username: url.searchParams.get("username") ?? "",
          photo_url: url.searchParams.get("photo_url") ?? "",
          auth_date: url.searchParams.get("auth_date") ?? "",
          hash: url.searchParams.get("hash") ?? "",
        }),
        intent,
        returnTo,
        currentAdminId: admin?.id ?? null,
      });

      const headers = new Headers({
        Location: buildRedirectUrl(
          outcome.returnTo,
          outcome.intent === "bind_admin" ? { oauth_bound: "telegram" } : undefined,
        ),
        "Cache-Control": "no-store",
      });
      if (outcome.intent === "visitor") {
        headers.append("Set-Cookie", buildOAuthCookieHeader(outcome.token));
      } else if (outcome.intent === "admin") {
        headers.append("Set-Cookie", buildAdminCookieHeader(outcome.adminToken));
      }
      return new Response(null, { status: 302, headers });
    }

    if (provider === "steam") {
      const admin = await getAdminSession();
      const outcome = await getOAuthService().completeSteamOpenIdCallback({
        queryParams: url.searchParams,
        stateCookieToken: stateCookie,
        currentAdminId: admin?.id ?? null,
      });

      const headers = new Headers({
        Location: buildRedirectUrl(
          outcome.returnTo,
          outcome.intent === "bind_admin" ? { oauth_bound: "steam" } : undefined,
        ),
        "Cache-Control": "no-store",
      });
      headers.append("Set-Cookie", clearOAuthStateCookieHeader());

      if (outcome.intent === "visitor") {
        headers.append("Set-Cookie", buildOAuthCookieHeader(outcome.token));
      } else if (outcome.intent === "admin") {
        headers.append("Set-Cookie", buildAdminCookieHeader(outcome.adminToken));
      }
      return new Response(null, { status: 302, headers });
    }

    const oauthError = url.searchParams.get("error");
    if (oauthError) {
      return redirectWithError("你已取消或拒绝第三方登录授权");
    }

    const code = url.searchParams.get("code")?.trim() ?? "";
    const state = url.searchParams.get("state")?.trim() ?? "";
    if (!code || !state) {
      return redirectWithError("缺少授权回调参数，请重试");
    }

    const admin = await getAdminSession();
    const outcome = await getOAuthService().completeOAuthCallback({
      provider,
      code,
      state,
      stateCookieToken: stateCookie,
      currentAdminId: admin?.id ?? null,
    });

    const headers = new Headers({
      Location: buildRedirectUrl(
        outcome.returnTo,
        outcome.intent === "bind_admin" ? { oauth_bound: provider } : undefined,
      ),
      "Cache-Control": "no-store",
    });
    headers.append("Set-Cookie", clearOAuthStateCookieHeader());

    if (outcome.intent === "visitor") {
      headers.append("Set-Cookie", buildOAuthCookieHeader(outcome.token));
    } else if (outcome.intent === "admin") {
      headers.append("Set-Cookie", buildAdminCookieHeader(outcome.adminToken));
    }
    return new Response(null, { status: 302, headers });
  } catch (err) {
    const message =
      err instanceof AppError
        ? err.message
        : "第三方登录失败，请稍后重试";
    return redirectWithError(message);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.login);

      const { provider: rawProvider } = await context.params;
      if (rawProvider !== "telegram") {
        throw errors.badRequest("仅 Telegram 登录支持 POST 回调");
      }

      const body = await parseJsonBody(request, telegramPostBodySchema);
      const admin = await getAdminSession();
      if (body.intent === "bind_admin" && !admin) {
        throw errors.unauthorized("请先登录管理后台后再执行绑定");
      }

      const outcome = await getOAuthService().completeTelegramAuth({
        payload: body.payload,
        intent: body.intent,
        returnTo: body.returnTo,
        currentAdminId: admin?.id ?? null,
      });

      const headers = new Headers({
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      if (outcome.intent === "visitor") {
        headers.append("Set-Cookie", buildOAuthCookieHeader(outcome.token));
      } else if (outcome.intent === "admin") {
        headers.append("Set-Cookie", buildAdminCookieHeader(outcome.adminToken));
      }

      return new Response(
        JSON.stringify({
          ok: true,
          intent: outcome.intent,
          returnTo: outcome.returnTo,
          ...(outcome.intent === "admin"
            ? { adminUser: outcome.adminUser }
            : { user: outcome.user }),
        }),
        { status: 200, headers },
      );
    },
    { request },
  );
}
