import { clearGithubCookieHeader } from "@/server/auth/cookies";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      return Response.json(
        { ok: true },
        {
          headers: {
            "Set-Cookie": clearGithubCookieHeader(),
            "Cache-Control": "no-store",
          },
        },
      );
    },
    { request },
  );
}
