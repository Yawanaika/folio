import { buildAdminCookieHeader } from "@/server/auth/cookies";
import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { getAuthService, totpActionInput } from "@/server/modules/auth";
import { getSettingsService } from "@/server/modules/settings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const admin = await requireAdminSession();
      return getAuthService().getTotpStatus(admin.id);
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.login);
      const admin = await requireAdminSession();

      const input = await parseJsonBody(request, totpActionInput);
      const authService = getAuthService();

      if (input.action === "setup") {
        const siteTitle = getSettingsService().getPublic().title || "Folio";
        return authService.beginTotpSetup(admin.id, siteTitle);
      }

      if (input.action === "enable") {
        const { recoveryCodes, token } = await authService.enableTotp(
          admin.id,
          input,
        );
        return Response.json(
          { enabled: true, recoveryCodes },
          {
            status: 200,
            headers: {
              "set-cookie": buildAdminCookieHeader(token),
              "cache-control": "no-store",
            },
          },
        );
      }

      if (input.action === "disable") {
        const { token } = await authService.disableTotp(admin.id, input);
        return Response.json(
          { enabled: false },
          {
            status: 200,
            headers: {
              "set-cookie": buildAdminCookieHeader(token),
              "cache-control": "no-store",
            },
          },
        );
      }

      const { recoveryCodes } = await authService.regenerateRecoveryCodes(
        admin.id,
        input,
      );
      return Response.json(
        { recoveryCodes },
        {
          status: 200,
          headers: { "cache-control": "no-store" },
        },
      );
    },
    { request },
  );
}
