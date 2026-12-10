import crypto from "node:crypto";
import { GET as handleUnifiedOAuthCallback } from "@/app/api/auth/oauth/[provider]/callback/route";
import {
  GITHUB_STATE_COOKIE,
  OAUTH_STATE_COOKIE,
} from "@/server/auth/constants";
import {
  buildGithubCookieHeader,
  clearGithubStateCookieHeader,
  readCookieFromRequest,
} from "@/server/auth/cookies";
import { getPublicSiteUrl } from "@/server/env";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import {
  getGithubAuthService,
  githubCallbackQuerySchema,
} from "@/server/modules/github-auth";

export const dynamic = "force-dynamic";

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const oauthStateCookie = readCookieFromRequest(request, OAUTH_STATE_COOKIE);
  const legacyStateCookie = readCookieFromRequest(request, GITHUB_STATE_COOKIE);
  const queryState = url.searchParams.get("state")?.trim() ?? "";
  const matchesLegacyState = Boolean(
    legacyStateCookie && queryState && timingSafeEquals(legacyStateCookie, queryState),
  );

  // Backward compatibility: existing GitHub OAuth apps configured with
  // `/api/auth/github/callback` may receive callbacks initiated by the unified
  // `/api/auth/oauth/github/login` flow (which sets `folio_oauth_state`).
  if (oauthStateCookie && !matchesLegacyState) {
    return handleUnifiedOAuthCallback(request, {
      params: Promise.resolve({ provider: "github" }),
    });
  }

  return handle(
    async () => {
      if (url.searchParams.has("error")) {
        const headers = new Headers();
        headers.append("Set-Cookie", clearGithubStateCookieHeader());
        headers.set(
          "Location",
          `${getPublicSiteUrl()}/auth/callback?error=cancelled`,
        );
        headers.set("Cache-Control", "no-store");
        return new Response(null, { status: 302, headers });
      }

      const query = githubCallbackQuerySchema.parse(
        Object.fromEntries(url.searchParams),
      );
      if (!legacyStateCookie || !timingSafeEquals(legacyStateCookie, query.state)) {
        throw errors.badRequest("登录状态已失效，请重新发起 GitHub 登录");
      }

      const result = await getGithubAuthService().handleCallback(query.code);
      const headers = new Headers();
      headers.append("Set-Cookie", clearGithubStateCookieHeader());
      headers.append("Set-Cookie", buildGithubCookieHeader(result.token));
      headers.set("Location", result.redirectUrl);
      headers.set("Cache-Control", "no-store");
      return new Response(null, { status: 302, headers });
    },
    { request },
  );
}
