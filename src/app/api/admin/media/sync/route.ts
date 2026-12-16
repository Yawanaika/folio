import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateMediaProtection } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getMediaService, syncMediaInput } from "@/server/modules/media";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.mediaSync);
      await requireAdmin();

      const input = await parseJsonBody(request, syncMediaInput);
      const result = await getMediaService().syncFromImagebed(input);
      if (result.inserted > 0 || result.updated > 0 || result.pruned > 0) {
        revalidateMediaProtection();
      }
      return result;
    },
    { request },
  );
}
