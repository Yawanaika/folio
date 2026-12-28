import { getRequestContentAccessContext } from "@/server/auth/content-unlock";
import { handle } from "@/server/http/handler";
import { getAlbumsService } from "@/server/modules/albums";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const url = new URL(request.url);
      const albumSlug = url.searchParams.get("album")?.trim() || undefined;
      const service = getAlbumsService();
      const accessCtx = await getRequestContentAccessContext(request);

      if (albumSlug) {
        const detail = service.getPublicAlbumBySlug(albumSlug, accessCtx);
        if (!detail) {
          return { albums: service.listPublicAlbums(accessCtx), photos: [] };
        }
        const isRestricted =
          detail.album.visibility && detail.album.visibility !== "public";
        const body = {
          album: detail.album,
          albums: service.listPublicAlbums(accessCtx),
          photos: detail.photos,
          locked: detail.locked,
        };
        if (isRestricted) {
          return Response.json(body, {
            headers: {
              "Cache-Control": "private, no-store",
              Vary: "Cookie",
            },
          });
        }
        return body;
      }

      const albums = service.listPublicAlbums(accessCtx);
      const photos = service.listPublicPhotos();
      return { albums, photos };
    },
    { request },
  );
}
