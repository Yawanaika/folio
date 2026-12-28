import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateContent } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getSeriesService,
  reorderSeriesPostsInput,
} from "@/server/modules/series";

export const dynamic = "force-dynamic";

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw errors.badRequest("无效的专栏 ID");
  }
  return n;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      await requireAdmin();
      const { id } = await context.params;
      const seriesId = parseId(id);
      return {
        seriesId,
        items: getSeriesService().listAdminChapters(seriesId),
      };
    },
    { request },
  );
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();
      enforceRateLimit(request, rateLimits.adminWrite);
      const { id } = await context.params;
      const seriesId = parseId(id);
      const input = await parseJsonBody(request, reorderSeriesPostsInput);
      const items = getSeriesService().reorderChapters(
        seriesId,
        input.orderedPostIds,
      );
      revalidateContent();
      return { seriesId, items };
    },
    { request },
  );
}
