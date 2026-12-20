import { positiveIntParam } from "@/server/http/params";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateMediaProtection } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getMediaService, updateMediaInput } from "@/server/modules/media";

export const dynamic = "force-dynamic";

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
      const input = await parseJsonBody(request, updateMediaInput);
      const updated = getMediaService().update(id, input);
      revalidateMediaProtection();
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
      const url = new URL(request.url);
      const deleteRemote =
        url.searchParams.get("deleteRemote") === "1" ||
        url.searchParams.get("deleteRemote") === "true";
      const force =
        url.searchParams.get("force") === "1" ||
        url.searchParams.get("force") === "true";

      const result = await getMediaService().delete(id, {
        deleteRemote,
        force,
      });
      revalidateMediaProtection();
      return result;
    },
    { request },
  );
}
