import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateMusic } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getMusicService, musicConfigSchema } from "@/server/modules/music";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const service = getMusicService();
      return {
        config: service.getConfig(),
        netease: service.getNeteaseAdminSettings(),
        playlists: service.listAdminPlaylists(),
        tracks: service.listAdminTracks(),
      };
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

      const input = await parseJsonBody(request, musicConfigSchema);
      const saved = getMusicService().saveConfig(input);
      revalidateMusic();
      return { config: saved };
    },
    { request },
  );
}
