import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateGames } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getOAuthService, saveOAuthSettingsInput } from "@/server/modules/oauth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const admin = await requireAdminSession();
      const oauth = getOAuthService();
      return {
        providers: oauth.getAllSettings(),
        bindings: oauth.listAdminBindings(admin.id),
      };
    },
    { request },
  );
}

export async function PUT(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();

      const input = await parseJsonBody(request, saveOAuthSettingsInput);
      const view = getOAuthService().saveProviderSettings(input.provider, {
        enabled: input.enabled,
        clientId: input.clientId,
        clientSecret: input.clientSecret,
        clearClientSecret: input.clearClientSecret,
        callbackUrl: input.callbackUrl,
      });
      if (input.provider === "steam") {
        revalidateGames();
      }
      return view;
    },
    { request },
  );
}
