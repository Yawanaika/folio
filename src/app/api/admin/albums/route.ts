import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidatePhotos } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { createAlbumInput, getAlbumsService } from "@/server/modules/albums";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      return { items: getAlbumsService().listAdminAlbums() };
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const input = await parseJsonBody(request, createAlbumInput);
      const created = getAlbumsService().createAlbum(input);
      revalidatePhotos();
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
