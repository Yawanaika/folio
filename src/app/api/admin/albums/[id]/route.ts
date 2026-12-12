import { positiveIntParam } from "@/server/http/params";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidatePhotos } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getAlbumsService, updateAlbumInput } from "@/server/modules/albums";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      await requireAdmin();
      const id = positiveIntParam.parse((await context.params).id);
      return getAlbumsService().getAdminAlbumById(id);
    },
    { request },
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const id = positiveIntParam.parse((await context.params).id);
      const input = await parseJsonBody(request, updateAlbumInput);
      const updated = getAlbumsService().updateAlbum(id, input);
      revalidatePhotos();
      return updated;
    },
    { request },
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const id = positiveIntParam.parse((await context.params).id);
      getAlbumsService().deleteAlbum(id);
      revalidatePhotos();
      return { ok: true, id };
    },
    { request },
  );
}
