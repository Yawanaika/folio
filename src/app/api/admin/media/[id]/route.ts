import { z } from "zod";
import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { assertWritable } from "@/server/http/write-guard";
import { getMediaService } from "@/server/modules/media";

export const dynamic = "force-dynamic";

const idParam = z.coerce.number().int().min(1);

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const id = idParam.parse((await context.params).id);
      const url = new URL(request.url);
      const deleteRemote =
        url.searchParams.get("deleteRemote") === "1" ||
        url.searchParams.get("deleteRemote") === "true";

      return getMediaService().delete(id, { deleteRemote });
    },
    { request },
  );
}
