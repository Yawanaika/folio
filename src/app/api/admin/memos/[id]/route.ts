import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateMemos } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getMemosService, updateMemoInput } from "@/server/modules/memos";

export const dynamic = "force-dynamic";

function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw errors.badRequest("无效的碎碎念 ID");
  }
  return id;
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

      const { id } = await context.params;
      const input = await parseJsonBody(request, updateMemoInput);
      const updated = getMemosService().update(parseId(id), input);
      revalidateMemos();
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

      const { id } = await context.params;
      getMemosService().delete(parseId(id));
      revalidateMemos();
      return { deleted: true };
    },
    { request },
  );
}
