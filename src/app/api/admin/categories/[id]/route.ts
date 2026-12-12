import { positiveIntParam } from "@/server/http/params";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateTaxonomy } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getTaxonomyService,
  updateCategoryInput,
} from "@/server/modules/taxonomy";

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

      const id = positiveIntParam.parse((await context.params).id);
      const input = await parseJsonBody(request, updateCategoryInput);
      const updated = getTaxonomyService().updateCategory(id, input);
      revalidateTaxonomy();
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

      const id = positiveIntParam.parse((await context.params).id);
      getTaxonomyService().deleteCategory(id);
      revalidateTaxonomy();
      return { ok: true, id };
    },
    { request },
  );
}
