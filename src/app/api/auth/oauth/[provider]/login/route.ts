import {
  buildOAuthStateCookieHeader,
  clearGithubStateCookieHeader,
} from "@/server/auth/cookies";
import { requireAdmin } from "@/server/auth/guard";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import {
  getOAuthService,
  oauthLoginIntentSchema,
  oauthProviderSchema,
  sanitizeReturnTo,
} from "@/server/modules/oauth";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  return handle(
    async () => {
      enforceRateLimit(request, rateLimits.login);

      const { provider: rawProvider } = await context.params;
      const parsedProvider = oauthProviderSchema.safeParse(rawProvider);
      if (!parsedProvider.success) {
        throw errors.badRequest("不支持的第三方登录平台");
      }

      const url = new URL(request.url);
      const parsedIntent = oauthLoginIntentSchema.safeParse(
        url.searchParams.get("intent") ?? "visitor",
      );
      const intent = parsedIntent.success ? parsedIntent.data : "visitor";

      if (intent === "bind_admin") {
        await requireAdmin();
      }

      const defaultReturn =
        intent === "admin"
          ? "/admin"
          : intent === "bind_admin"
            ? "/admin/settings#oauth"
            : "/";
      const returnTo = sanitizeReturnTo(
        url.searchParams.get("returnTo"),
        defaultReturn,
      );

      const { authorizeUrl, stateToken } =
        await getOAuthService().createAuthorizationRequest({
          provider: parsedProvider.data,
          intent,
          returnTo,
        });

      const headers = new Headers({
        Location: authorizeUrl,
        "Cache-Control": "no-store",
      });
      headers.append("Set-Cookie", buildOAuthStateCookieHeader(stateToken));
      if (parsedProvider.data === "github") {
        headers.append("Set-Cookie", clearGithubStateCookieHeader());
      }

      return new Response(null, { status: 302, headers });
    },
    { request },
  );
}
