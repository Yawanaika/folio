import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateAnime } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getAnimeService,
  updateAnimeAdminConfigSchema,
} from "@/server/modules/anime";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      return getAnimeService().getAdminOverview();
    },
    { request },
  );
}

export async function PUT(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const input = await parseJsonBody(request, updateAnimeAdminConfigSchema);
      const service = getAnimeService();
      service.saveConfig(input);
      revalidateAnime();
      return service.getAdminOverview();
    },
    { request },
  );
}
