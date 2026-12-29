import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateGames } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { gamesPageConfigSchema, getGamesService } from "@/server/modules/games";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      return getGamesService().getAdminOverview();
    },
    { request },
  );
}

export async function PUT(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();

      const input = await parseJsonBody(request, gamesPageConfigSchema);
      const service = getGamesService();
      service.saveConfig(input);
      revalidateGames();
      return service.getAdminOverview();
    },
    { request },
  );
}
