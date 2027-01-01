import { positiveIntParam } from "@/server/http/params";
import { requireAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateGames } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getOAuthService } from "@/server/modules/oauth";

export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      const admin = await requireAdminSession();
      const accountId = positiveIntParam.parse((await context.params).id);
      const unbound = getOAuthService().unbindAdminAccount(admin.id, accountId);
      if (unbound.provider === "steam") {
        revalidateGames();
      }
      return { ok: true, id: accountId };
    },
    { request },
  );
}
