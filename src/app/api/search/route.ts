import { parseSearchParams } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getSearchService, searchQuerySchema } from "@/server/modules/search";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    () => {
      enforceRateLimit(request, rateLimits.search);
      const query = parseSearchParams(request, searchQuerySchema);
      return getSearchService().search(query);
    },
    { request },
  );
}
