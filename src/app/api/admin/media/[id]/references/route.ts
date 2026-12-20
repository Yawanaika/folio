import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { positiveIntParam } from "@/server/http/params";
import { getMediaService } from "@/server/modules/media";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      await requireAdmin();
      const id = positiveIntParam.parse((await context.params).id);
      const references = getMediaService().getReferences(id);
      return { id, count: references.length, references };
    },
    { request },
  );
}
