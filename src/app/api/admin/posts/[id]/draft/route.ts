import { positiveIntParam } from "@/server/http/params";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { assertWritable } from "@/server/http/write-guard";
import { getPostsService, postSnapshotSchema } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      await requireAdmin();
      const id = positiveIntParam.parse((await context.params).id);
      return { draft: getPostsService().getDraft(id) };
    },
    { request },
  );
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const id = positiveIntParam.parse((await context.params).id);
      const snapshot = await parseJsonBody(request, postSnapshotSchema);
      return getPostsService().saveDraft(id, snapshot);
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
      getPostsService().deleteDraft(id);
      return { ok: true };
    },
    { request },
  );
}
