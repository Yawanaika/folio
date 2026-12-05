import { parseSearchParams } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { getPostsService, publicPostListQuery } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    () => {
      const query = parseSearchParams(request, publicPostListQuery);
      return getPostsService().listPublic(query);
    },
    { request },
  );
}
