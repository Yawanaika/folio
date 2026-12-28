import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildAdminCookieHeader,
  readCookieFromRequest,
} from "@/server/auth/cookies";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import {
  clearWebAuthnChallengeCookie,
  getPasskeyService,
  resolveWebAuthnRpAndOrigins,
  WEBAUTHN_CHALLENGE_COOKIE,
} from "@/server/modules/auth/passkey";

export const dynamic = "force-dynamic";

const finishLoginSchema = z.object({
  credentialId: z.string().min(4).max(1024),
  authenticatorData: z.string().min(10).max(8192),
  clientDataJSON: z.string().min(10).max(8192),
  signature: z.string().min(10).max(4096),
});

export async function GET(request: Request) {
  return handle(
    async () => {
      enforceRateLimit(request, rateLimits.login);
      const { rpId } = resolveWebAuthnRpAndOrigins(request);
      const { options, cookie } = getPasskeyService().beginAuthentication(rpId);
      return NextResponse.json(
        { options },
        { headers: { "Set-Cookie": cookie, "Cache-Control": "no-store" } },
      );
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      enforceRateLimit(request, rateLimits.login);

      const input = await parseJsonBody(request, finishLoginSchema, 24 * 1024);
      const { allowedOrigins } = resolveWebAuthnRpAndOrigins(request);
      const challengeCookieRaw = readCookieFromRequest(
        request,
        WEBAUTHN_CHALLENGE_COOKIE,
      );

      const result = await getPasskeyService().finishAuthentication({
        credentialId: input.credentialId,
        authenticatorData: input.authenticatorData,
        clientDataJSON: input.clientDataJSON,
        signature: input.signature,
        challengeCookieRaw,
        allowedOrigins,
      });

      const response = NextResponse.json(
        { ok: true, user: result.user },
        { headers: { "Cache-Control": "no-store" } },
      );
      response.headers.append("Set-Cookie", buildAdminCookieHeader(result.token));
      response.headers.append("Set-Cookie", clearWebAuthnChallengeCookie());
      return response;
    },
    { request },
  );
}
