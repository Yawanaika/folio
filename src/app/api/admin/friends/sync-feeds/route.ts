import { requireAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { getFriendsService } from "@/server/modules/friends";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminWrite);
      return getFriendsService().syncAllFeeds();
    },
    { request },
  );
}
