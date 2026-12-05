import { requireAdmin } from "@/server/auth/guard";
import { parseSearchParams } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { getMediaService, mediaListQuery } from "@/server/modules/media";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const query = parseSearchParams(request, mediaListQuery);
      return getMediaService().list(query);
    },
    { request },
  );
}
