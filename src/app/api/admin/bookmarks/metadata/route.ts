import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import {
  bookmarkMetadataInput,
  fetchBookmarkMetadata,
} from "@/server/modules/bookmarks";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      await requireAdmin();
      enforceRateLimit(request, rateLimits.bookmarkMetadata);

      const { url } = await parseJsonBody(request, bookmarkMetadataInput);
      return fetchBookmarkMetadata(url);
    },
    { request },
  );
}
