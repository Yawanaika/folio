import { getRequestContentAccessContext } from "@/server/auth/content-unlock";
import { handle } from "@/server/http/handler";
import { buildVisitorKey } from "@/server/http/ip";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { getReactionsService } from "@/server/modules/reactions";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  return handle(
    async () => {
      const { slug } = await context.params;
      const visitorKey = buildVisitorKey(request);
      const accessCtx = await getRequestContentAccessContext(request);
      const status = getReactionsService().getPostLikeStatus(
        slug,
        visitorKey,
        accessCtx,
      );
      return Response.json(status, {
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      });
    },
    { request },
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.like);

      const { slug } = await context.params;
      const visitorKey = buildVisitorKey(request);
      const accessCtx = await getRequestContentAccessContext(request);
      return getReactionsService().likePost(slug, visitorKey, accessCtx);
    },
    { request },
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.like);

      const { slug } = await context.params;
      const visitorKey = buildVisitorKey(request);
      const accessCtx = await getRequestContentAccessContext(request);
      return getReactionsService().unlikePost(slug, visitorKey, accessCtx);
    },
    { request },
  );
}
