import { handle } from "@/server/http/handler";
import { getAlbumsService } from "@/server/modules/albums";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    () => {
      const url = new URL(request.url);
      const albumSlug = url.searchParams.get("album")?.trim() || undefined;
      const service = getAlbumsService();
      return {
        albums: service.listPublicAlbums(),
        photos: service.listPublicPhotos(albumSlug),
      };
    },
    { request },
  );
}
