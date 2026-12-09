import {
  clearGithubCookieHeader,
  clearOAuthCookieHeader,
} from "@/server/auth/cookies";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      const headers = new Headers({ "Content-Type": "application/json" });
      headers.append("Set-Cookie", clearOAuthCookieHeader());
      headers.append("Set-Cookie", clearGithubCookieHeader());
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    },
    { request },
  );
}
