import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { buildVisitorKey } from "@/server/http/ip";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateMemos } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getReactionsService } from "@/server/modules/reactions";

export const dynamic = "force-dynamic";

function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw errors.badRequest("无效的碎碎念 ID");
  }
  return id;
}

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
      const res = getReactionsService().likeMemo(
        parseId(id),
        buildVisitorKey(request),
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
      const res = getReactionsService().unlikeMemo(
        parseId(id),
        buildVisitorKey(request),
      );
      revalidateMemos();
      return res;
    },
    { request },
  );
}
