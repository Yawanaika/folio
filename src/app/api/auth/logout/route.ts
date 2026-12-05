import { clearAdminCookieHeader } from "@/server/auth/cookies";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    () => {
      assertSameOrigin(request);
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
