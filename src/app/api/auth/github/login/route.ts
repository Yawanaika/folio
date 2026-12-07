import crypto from "node:crypto";
import { buildGithubStateCookieHeader } from "@/server/auth/cookies";
import { handle } from "@/server/http/handler";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getGithubAuthService } from "@/server/modules/github-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      enforceRateLimit(request, rateLimits.login);
      const state = crypto.randomBytes(16).toString("hex");
      const location = getGithubAuthService().loginUrl(state);
      return new Response(null, {
        status: 302,
        headers: {
          Location: location,
          "Set-Cookie": buildGithubStateCookieHeader(state),
          "Cache-Control": "no-store",
        },
      });
    },
    { request },
  );
}
