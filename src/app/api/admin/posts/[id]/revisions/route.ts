import { positiveIntParam } from "@/server/http/params";
import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getPostsService } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      await requireAdmin();
      const id = positiveIntParam.parse((await context.params).id);
      return { items: getPostsService().listRevisions(id) };
    },
    { request },
  );
}
