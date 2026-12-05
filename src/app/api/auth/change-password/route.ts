import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { assertWritable } from "@/server/http/write-guard";
import { changePasswordInput, getAuthService } from "@/server/modules/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      const admin = await requireAdmin();
      const input = await parseJsonBody(request, changePasswordInput);
      await getAuthService().changePassword(admin.id, input);
      return { ok: true };
    },
    { request },
  );
}
