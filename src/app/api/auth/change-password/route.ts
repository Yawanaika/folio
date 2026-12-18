import { buildAdminCookieHeader } from "@/server/auth/cookies";
import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { changePasswordInput, getAuthService } from "@/server/modules/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.login);
      const admin = await requireAdminSession();
      const input = await parseJsonBody(request, changePasswordInput);
      const { token } = await getAuthService().changePassword(admin.id, input);
      return Response.json(
        { ok: true },
        {
          status: 200,
          headers: {
            "set-cookie": buildAdminCookieHeader(token),
            "cache-control": "no-store",
          },
        },
      );
    },
    { request },
  );
}
