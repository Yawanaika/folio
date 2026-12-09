import { z } from "zod";
import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { assertWritable } from "@/server/http/write-guard";
import { getOAuthService } from "@/server/modules/oauth";

export const dynamic = "force-dynamic";

const idParamSchema = z.coerce.number().int().min(1);

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      const admin = await requireAdmin();
      const accountId = idParamSchema.parse((await context.params).id);
      getOAuthService().unbindAdminAccount(admin.id, accountId);
      return { ok: true, id: accountId };
    },
    { request },
  );
}
