import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateBookmarks } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getPortabilityService,
  importBookmarksInput,
} from "@/server/modules/portability";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminWrite);
      const input = await parseJsonBody(
        request,
        importBookmarksInput,
        4 * 1024 * 1024,
      );
      const summary = getPortabilityService().importBookmarks(input);
      revalidateBookmarks();
      return summary;
    },
    { request },
  );
}
