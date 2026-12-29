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

      const withCacheGuard = (
        body: unknown,
        albums: Array<{ visibility?: string }>,
        extraRestricted = false,
      ) => {
        const hasRestricted =
          extraRestricted ||
          albums.some((a) => a.visibility && a.visibility !== "public");
        if (hasRestricted) {
          return Response.json(body, {
            headers: {
              "Cache-Control": "private, no-store",
              Vary: "Cookie",
            },
          });
        }
        return body;
      };

      if (albumSlug) {
        const detail = service.getPublicAlbumBySlug(albumSlug, accessCtx);
        const albums = service.listPublicAlbums(accessCtx);
        if (!detail) {
          return withCacheGuard({ albums, photos: [] }, albums);
        }
        const isRestricted = Boolean(
          detail.album.visibility && detail.album.visibility !== "public",
        );
        const body = {
          album: detail.album,
          albums,
          photos: detail.photos,
          locked: detail.locked,
        };
        return withCacheGuard(body, albums, isRestricted);
      }

      const albums = service.listPublicAlbums(accessCtx);
      const photos = service.listPublicPhotos();
      return withCacheGuard({ albums, photos }, albums);
    },
    { request },
  );
}
