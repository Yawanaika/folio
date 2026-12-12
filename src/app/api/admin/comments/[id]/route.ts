import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { parsePositiveIntId } from "@/server/http/params";
import { revalidateComments } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getCommentsService,
  updateCommentStatusInput,
} from "@/server/modules/comments";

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
      const input = await parseJsonBody(request, updateCommentStatusInput);
      getCommentsService().updateStatus(parsePositiveIntId(id, "无效的评论 ID"), input.status);
      revalidateComments();
      return { updated: true };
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
      getCommentsService().delete(parsePositiveIntId(id, "无效的评论 ID"));
      revalidateComments();
      return { deleted: true };
    },
    { request },
  );
}
