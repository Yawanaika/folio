import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { parsePositiveIntId } from "@/server/http/params";
import { revalidateMemos } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getMemosService, updateMemoInput } from "@/server/modules/memos";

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

      const { id } = await context.params;
      const input = await parseJsonBody(request, updateMemoInput);
      const updated = getMemosService().update(parsePositiveIntId(id, "无效的碎碎念 ID"), input);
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
      getMemosService().delete(parsePositiveIntId(id, "无效的碎碎念 ID"));
      revalidateMemos();
      return { deleted: true };
    },
    { request },
  );
}
