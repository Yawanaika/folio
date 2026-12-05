import { handle } from "@/server/http/handler";
import { getTaxonomyService } from "@/server/modules/taxonomy";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(() => ({ items: getTaxonomyService().listCategories() }), {
    request,
  });
}
