import { positiveIntParam } from "@/server/http/params";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidatePhotos } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getAlbumsService, updatePhotoInput } from "@/server/modules/albums";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ photoId: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const photoId = positiveIntParam.parse((await context.params).photoId);
      const input = await parseJsonBody(request, updatePhotoInput);
      const updated = getAlbumsService().updatePhoto(photoId, input);
      revalidatePhotos();
      return updated;
    },
    { request },
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ photoId: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const photoId = positiveIntParam.parse((await context.params).photoId);
      const removed = getAlbumsService().deletePhoto(photoId);
      revalidatePhotos();
      return { ok: true, ...removed };
    },
    { request },
  );
}
