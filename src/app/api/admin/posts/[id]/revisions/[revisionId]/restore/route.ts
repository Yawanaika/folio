import { positiveIntParam } from "@/server/http/params";
import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateContent } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getPostsService } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; revisionId: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const params = await context.params;
      const postId = positiveIntParam.parse(params.id);
      const revisionId = positiveIntParam.parse(params.revisionId);
      const restored = getPostsService().restoreRevision(postId, revisionId);
      revalidateContent(restored.slug);
      return restored;
    },
    { request },
  );
}
