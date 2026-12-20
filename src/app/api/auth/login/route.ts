import { buildAdminCookieHeader } from "@/server/auth/cookies";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getAuthService, loginInput } from "@/server/modules/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      enforceRateLimit(request, rateLimits.login);

      const input = await parseJsonBody(request, loginInput);
      const result = await getAuthService().login(input);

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

      return Response.json(
        { user: result.user },
        {
          status: 200,
          headers: {
            "set-cookie": buildAdminCookieHeader(result.token),
            "cache-control": "no-store",
          },
        },
      );
    },
    { request },
  );
}
