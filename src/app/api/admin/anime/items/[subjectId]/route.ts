import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { parsePositiveIntId } from "@/server/http/params";
import { revalidateAnime } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getAnimeService,
  updateAnimeItemAnnotationSchema,
} from "@/server/modules/anime";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ subjectId: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const { subjectId: rawId } = await context.params;
      const subjectId = parsePositiveIntId(rawId, "无效的 Bangumi 条目 ID");
      const input = await parseJsonBody(
        request,
        updateAnimeItemAnnotationSchema,
      );
      const updated = getAnimeService().updateItemAnnotation(subjectId, input);
      revalidateAnime();
      return updated;
    },
    { request },
  );
}
