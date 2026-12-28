import { NextResponse } from "next/server";
import { z } from "zod";
import { readCookieFromRequest } from "@/server/auth/cookies";
import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  clearWebAuthnChallengeCookie,
  getPasskeyService,
  resolveWebAuthnRpAndOrigins,
  WEBAUTHN_CHALLENGE_COOKIE,
} from "@/server/modules/auth/passkey";
import { getSettingsService } from "@/server/modules/settings";

export const dynamic = "force-dynamic";

const finishRegisterSchema = z.object({
  label: z.string().trim().max(60).optional().default("Passkey 设备"),
  attestationObject: z.string().min(10).max(16384),
  clientDataJSON: z.string().min(10).max(8192),
  transports: z.array(z.string().max(24)).max(6).optional(),
});

export async function GET(request: Request) {
  return handle(
    async () => {
      const admin = await requireAdminSession();
      const service = getPasskeyService();
      const url = new URL(request.url);
      if (url.searchParams.get("options") === "1") {
        const { rpId } = resolveWebAuthnRpAndOrigins(request);
        const siteTitle = getSettingsService().getPublic().title || "Folio";
        const { options, cookie } = service.beginRegistration({
          userId: admin.id,
          username: admin.username,
          displayName: admin.displayName,
          rpId,
          rpName: siteTitle,
        });
        return NextResponse.json(
          { options },
          { headers: { "Set-Cookie": cookie, "Cache-Control": "no-store" } },
        );
      }
      return { items: service.listForUser(admin.id) };
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      const admin = await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminWrite);

      const input = await parseJsonBody(request, finishRegisterSchema, 32 * 1024);
      const { allowedOrigins } = resolveWebAuthnRpAndOrigins(request);
      const challengeCookieRaw = readCookieFromRequest(
        request,
        WEBAUTHN_CHALLENGE_COOKIE,
      );

      const created = getPasskeyService().finishRegistration({
        userId: admin.id,
        label: input.label,
        attestationObject: input.attestationObject,
        clientDataJSON: input.clientDataJSON,
        transports: input.transports,
        challengeCookieRaw,
        allowedOrigins,
      });

      return NextResponse.json(created, {
        headers: {
          "Set-Cookie": clearWebAuthnChallengeCookie(),
          "Cache-Control": "no-store",
        },
      });
    },
    { request },
  );
}

export async function DELETE(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      const admin = await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminWrite);

      const id = Number(new URL(request.url).searchParams.get("id"));
      if (!Number.isSafeInteger(id) || id <= 0) {
        throw errors.badRequest("无效的 Passkey ID");
      }
      getPasskeyService().deleteCredential(admin.id, id);
      return { ok: true };
    },
    { request },
  );
}
