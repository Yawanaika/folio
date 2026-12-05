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
      return getReactionsService().getPostLikeStatus(slug, visitorKey);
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
      return getReactionsService().likePost(slug, visitorKey);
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
      return getReactionsService().unlikePost(slug, visitorKey);
    },
    { request },
  );
}
