import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getMusicService } from "@/server/modules/music";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const service = getMusicService();
      return {
        netease: service.getNeteaseAdminSettings(),
        playlists: service.listAdminPlaylists(),
        tracks: service.listAdminTracks(),
      };
    },
    { request },
  );
}
