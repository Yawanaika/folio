import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { createSeriesInput, getSeriesService } from "@/server/modules/series";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      return { items: getSeriesService().listAdmin() };
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();
      enforceRateLimit(request, rateLimits.adminWrite);
      const input = await parseJsonBody(request, createSeriesInput);
      return getSeriesService().create(input);
    },
    { request },
  );
}
