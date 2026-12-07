import { handle } from "@/server/http/handler";
import { getBookmarksService } from "@/server/modules/bookmarks";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const url = new URL(request.url);
      const category = url.searchParams.get("category")?.trim() || undefined;
      const service = getBookmarksService();
      return {
        items: service.listPublic(category),
        categories: service.listPublicCategories(),
      };
    },
    { request },
  );
}
