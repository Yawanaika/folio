import { getRequestContentAccessContext } from "@/server/auth/content-unlock";
import { handle } from "@/server/http/handler";
import { buildVisitorKey, isBotUserAgent } from "@/server/http/ip";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { getReactionsService } from "@/server/modules/reactions";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.view);

      if (isBotUserAgent(request)) {
        return { views: null, counted: false };
      }

      const { slug } = await context.params;
      const visitorKey = buildVisitorKey(request);
      const accessCtx = await getRequestContentAccessContext(request);
      return getReactionsService().recordPostView(
        slug,
        visitorKey,
        new Date(),
        accessCtx,
      );
    },
    { request },
  );
}
