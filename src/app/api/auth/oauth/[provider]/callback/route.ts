import { z } from "zod";
import { OAUTH_STATE_COOKIE } from "@/server/auth/constants";
import {
  buildAdminCookieHeader,
  buildOAuthCookieHeader,
  buildTotpChallengeCookieHeader,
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
import { revalidateGames } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getOAuthService,
  OAUTH_PROVIDER_LABELS,
  oauthLoginIntentSchema,
  oauthProviderSchema,
  sanitizeReturnTo,
  telegramAuthPayloadSchema,
  type OAuthCallbackOutcome,
} from "@/server/modules/oauth";

export const dynamic = "force-dynamic";

const telegramPostBodySchema = z.object({
  payload: telegramAuthPayloadSchema,
  intent: oauthLoginIntentSchema.default("visitor"),
  returnTo: z.string().max(512).optional().default("/"),
});

function buildRedirectUrl(pathOrRelative: string, query?: Record<string, string>): string {
  const base = getPublicSiteUrl();
  const baseOrigin = new URL(`${base}/`).origin;
  const safePath = sanitizeReturnTo(pathOrRelative, "/");
  let target = new URL(safePath, `${base}/`);
  if (target.origin !== baseOrigin) {
    target = new URL("/", `${base}/`);
  }
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v) target.searchParams.set(k, v);
    }
  }
  return target.toString();
}

function buildOAuthOutcomeResponse(
  outcome: OAuthCallbackOutcome,
  boundProvider: string,
): Response {
  if (outcome.intent === "admin" && outcome.requiresTotp) {
    const headers = new Headers({
      Location: buildRedirectUrl("/admin/login"),
      "Cache-Control": "no-store",
    });
    headers.append("Set-Cookie", clearOAuthStateCookieHeader());
    headers.append(
      "Set-Cookie",
      buildTotpChallengeCookieHeader(outcome.challengeToken),
    );
    return new Response(null, { status: 302, headers });
  }

  const headers = new Headers({
    Location: buildRedirectUrl(
      outcome.returnTo,
      outcome.intent === "bind_admin"
        ? { oauth_bound: boundProvider }
        : undefined,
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
      assertWritable();
      const intentParam = oauthLoginIntentSchema.safeParse(
        url.searchParams.get("intent") ?? "visitor",
      );
      const intent = intentParam.success ? intentParam.data : "visitor";
      // GET callbacks cannot carry a CSRF state token for Telegram widgets;
      // privileged admin login/binding must use the same-origin POST endpoint.
      if (intent !== "visitor") {
        return redirectWithError(
          "Telegram 管理员登录或绑定必须通过安全表单提交，请重试",
        );
      }
      const returnTo = sanitizeReturnTo(url.searchParams.get("returnTo"), "/");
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
        intent: "visitor",
        returnTo,
        currentAdminId: null,
      });

      const headers = new Headers({
        Location: buildRedirectUrl(outcome.returnTo),
        "Cache-Control": "no-store",
      });
      if (outcome.intent === "visitor") {
        headers.append("Set-Cookie", buildOAuthCookieHeader(outcome.token));
      }
      return new Response(null, { status: 302, headers });
    }

    if (provider === "steam") {
      if (statePreview?.intent !== "admin") {
        assertWritable();
      }
      const admin = await getAdminSession();
      const outcome = await getOAuthService().completeSteamOpenIdCallback({
        queryParams: url.searchParams,
        stateCookieToken: stateCookie,
        currentAdminId: admin?.id ?? null,
      });
      if (outcome.intent === "bind_admin") {
        revalidateGames();
      }

      return buildOAuthOutcomeResponse(outcome, "steam");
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

    if (statePreview?.intent !== "admin") {
      assertWritable();
    }
    const admin = await getAdminSession();
    const outcome = await getOAuthService().completeOAuthCallback({
      provider,
      code,
      state,
      stateCookieToken: stateCookie,
      currentAdminId: admin?.id ?? null,
    });

    return buildOAuthOutcomeResponse(outcome, provider);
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
      enforceRateLimit(request, rateLimits.login);

      const { provider: rawProvider } = await context.params;
      if (rawProvider !== "telegram") {
        throw errors.badRequest("仅 Telegram 登录支持 POST 回调");
      }

      const body = await parseJsonBody(request, telegramPostBodySchema);
      if (body.intent !== "admin") {
        assertWritable();
      }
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
      } else if (outcome.intent === "admin" && outcome.requiresTotp) {
        headers.append(
          "Set-Cookie",
          buildTotpChallengeCookieHeader(outcome.challengeToken),
        );
        return new Response(
          JSON.stringify({
            ok: true,
            intent: "admin",
            requiresTotp: true,
            provider: outcome.provider,
            providerLabel: OAUTH_PROVIDER_LABELS[outcome.provider],
            returnTo: outcome.returnTo,
          }),
          { status: 200, headers },
        );
      } else if (outcome.intent === "admin") {
        headers.append("Set-Cookie", buildAdminCookieHeader(outcome.adminToken));
      }

      return new Response(
        JSON.stringify({
          ok: true,
          intent: outcome.intent,
          returnTo: outcome.returnTo,
          ...(outcome.intent === "admin"
            ? { requiresTotp: false, adminUser: outcome.adminUser }
            : { user: outcome.user }),
        }),
        { status: 200, headers },
      );
    },
    { request },
  );
}
