import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateTaxonomy } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  createCategoryInput,
  getTaxonomyService,
} from "@/server/modules/taxonomy";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      return { items: getTaxonomyService().listCategories() };
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const input = await parseJsonBody(request, createCategoryInput);
      const created = getTaxonomyService().createCategory(input);
      revalidateTaxonomy();
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
