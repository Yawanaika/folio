import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateGames } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getGamesService } from "@/server/modules/games";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();
      enforceRateLimit(request, rateLimits.steamSync);

      const result = await getGamesService().syncNow();
      revalidateGames();
      return result.overview;
    },
    { request },
  );
}
