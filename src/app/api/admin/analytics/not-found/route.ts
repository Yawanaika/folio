import { requireAdmin } from "@/server/auth/guard";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { getRedirectsService } from "@/server/modules/redirects";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();
      enforceRateLimit(request, rateLimits.adminWrite);
      const rawId = new URL(request.url).searchParams.get("id");
      if (rawId !== null) {
        const num = Number(rawId);
        if (!Number.isSafeInteger(num) || num <= 0) {
          throw errors.badRequest("无效的 404 记录 ID");
        }
        getRedirectsService().deleteNotFound(num);
      } else {
        getRedirectsService().deleteNotFound();
      }
      return { ok: true };
    },
    { request },
  );
}
