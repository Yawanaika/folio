import { z } from "zod";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { assertWritable } from "@/server/http/write-guard";
import { getPostsService, postSnapshotSchema } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

const idParam = z.coerce.number().int().min(1);

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      await requireAdmin();
      const id = idParam.parse((await context.params).id);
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

      const id = idParam.parse((await context.params).id);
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

      const id = idParam.parse((await context.params).id);
      getPostsService().deleteDraft(id);
      return { ok: true };
    },
    { request },
  );
}
