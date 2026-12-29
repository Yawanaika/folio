import { getRequestContentAccessContext } from "@/server/auth/content-unlock";
import { handle } from "@/server/http/handler";
import { buildVisitorKey } from "@/server/http/ip";
import { assertSameOrigin } from "@/server/http/origin";
import { parsePositiveIntId } from "@/server/http/params";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateMemos } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getReactionsService } from "@/server/modules/reactions";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.like);

      const { id } = await context.params;
      const accessCtx = await getRequestContentAccessContext(request);
      const res = getReactionsService().likeMemo(
        parsePositiveIntId(id, "无效的碎碎念 ID"),
        buildVisitorKey(request),
        accessCtx,
      );
      revalidateMemos();
      return res;
    },
    { request },
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.like);

      const { id } = await context.params;
      const accessCtx = await getRequestContentAccessContext(request);
      const res = getReactionsService().unlikeMemo(
        parsePositiveIntId(id, "无效的碎碎念 ID"),
        buildVisitorKey(request),
        accessCtx,
      );
      revalidateMemos();
      return res;
    },
    { request },
  );
}
