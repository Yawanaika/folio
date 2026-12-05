import { z } from "zod";
import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getPostsService } from "@/server/modules/posts";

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
      return { items: getPostsService().listRevisions(id) };
    },
    { request },
  );
}
