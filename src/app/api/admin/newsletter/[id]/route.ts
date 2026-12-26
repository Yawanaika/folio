import { requireAdminSession } from "@/server/auth/guard";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { getNewsletterService } from "@/server/modules/newsletter";

export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminWrite);
      const { id } = await context.params;
      const num = Number(id);
      if (!Number.isSafeInteger(num) || num <= 0) {
        throw errors.badRequest("无效的订阅者 ID");
      }
      getNewsletterService().deleteSubscriber(num);
      return { ok: true };
    },
    { request },
  );
}
