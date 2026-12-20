import { TOTP_CHALLENGE_COOKIE } from "@/server/auth/constants";
import {
  buildAdminCookieHeader,
  clearTotpChallengeCookieHeader,
  readCookieFromRequest,
} from "@/server/auth/cookies";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getAuthService, loginRouteInput } from "@/server/modules/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      enforceRateLimit(request, rateLimits.login);

      const input = await parseJsonBody(request, loginRouteInput);
      const serviceInput =
        "useChallengeCookie" in input
          ? (() => {
              const cookieToken = readCookieFromRequest(
                request,
                TOTP_CHALLENGE_COOKIE,
              );
              if (!cookieToken) {
                throw errors.unauthorized("两步验证会话已过期，请重新登录");
              }
              return {
                challengeToken: cookieToken,
                totpCode: input.totpCode,
              };
            })()
          : input;

      const result = await getAuthService().login(serviceInput);

      if (result.requiresTotp) {
        return Response.json(
          {
            requiresTotp: true,
            challengeToken: result.challengeToken,
          },
          {
            status: 200,
            headers: {
              "cache-control": "no-store",
            },
          },
        );
      }

      const headers = new Headers({
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      headers.append("set-cookie", buildAdminCookieHeader(result.token));
      headers.append("set-cookie", clearTotpChallengeCookieHeader());

      return new Response(
        JSON.stringify({
          user: result.user,
          ...(result.returnTo ? { returnTo: result.returnTo } : {}),
        }),
        { status: 200, headers },
      );
    },
    { request },
  );
}

export async function DELETE(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      const headers = new Headers({
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      headers.append("set-cookie", clearTotpChallengeCookieHeader());
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers,
      });
    },
    { request },
  );
}
