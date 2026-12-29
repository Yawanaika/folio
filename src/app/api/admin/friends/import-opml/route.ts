import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateFriends } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getFriendsService, importOpmlInput } from "@/server/modules/friends";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminWrite);

      const input = await parseJsonBody(request, importOpmlInput, 1_100_000);
      const summary = getFriendsService().importOpml(input);
      revalidateFriends();
      return summary;
    },
    { request },
  );
}
