import { positiveIntParam } from "@/server/http/params";
import { requireAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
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
      getOAuthService().unbindAdminAccount(admin.id, accountId);
      return { ok: true, id: accountId };
    },
    { request },
  );
}
