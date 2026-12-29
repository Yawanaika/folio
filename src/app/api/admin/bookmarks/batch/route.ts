import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateBookmarks } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  batchBookmarksInput,
  getBookmarksService,
} from "@/server/modules/bookmarks";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminWrite);
      const input = await parseJsonBody(request, batchBookmarksInput);
      const result = getBookmarksService().batchUpdate(input);
      revalidateBookmarks();
      return result;
    },
    { request },
  );
}
