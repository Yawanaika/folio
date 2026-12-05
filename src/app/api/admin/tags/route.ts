import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateTaxonomy } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { createTagInput, getTaxonomyService } from "@/server/modules/taxonomy";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      return { items: getTaxonomyService().listTags() };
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

      const input = await parseJsonBody(request, createTagInput);
      const created = getTaxonomyService().createTag(input);
      revalidateTaxonomy();
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
