import { handle } from "@/server/http/handler";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getMusicService } from "@/server/modules/music";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      enforceRateLimit(request, rateLimits.search);
      const url = new URL(request.url);
      const playlist = url.searchParams.get("playlist")?.trim() || undefined;
      const payload = await getMusicService().getPlayablePlaylist(
        undefined,
        playlist,
      );
      return Response.json(payload, {
        headers: {
          "cache-control":
            payload.songs.length > 0
              ? "public, max-age=300, stale-while-revalidate=600"
              : "no-store",
        },
      });
    },
    { request },
  );
}
