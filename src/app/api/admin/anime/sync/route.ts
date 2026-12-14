import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateAnime } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getAnimeService } from "@/server/modules/anime";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();
      enforceRateLimit(request, rateLimits.bangumiSync);

      const overview = await getAnimeService().syncNow();
      revalidateAnime();
      return overview;
    },
    { request },
  );
}
