import { clearAdminCookieHeader } from "@/server/auth/cookies";
import { getAdminSession } from "@/server/auth/guard";
import { env } from "@/server/env";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { getAuthService } from "@/server/modules/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      if (!env.SITE_READ_ONLY) {
        try {
          const admin = await getAdminSession();
          if (admin) {
            getAuthService().revokeSessions(admin.id);
          }
        } catch {
          // Never block logout cookie clearing if DB is temporarily unavailable.
        }
      }
      return Response.json(
        { ok: true },
        {
          status: 200,
          headers: {
            "set-cookie": clearAdminCookieHeader(),
            "cache-control": "no-store",
          },
        },
      );
    },
    { request },
  );
}
