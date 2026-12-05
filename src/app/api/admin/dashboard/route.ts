import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getMediaService } from "@/server/modules/media";
import { getPostsService } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const postStats = getPostsService().getDashboardStats();
      const mediaList = getMediaService().list({ page: 1, size: 1 });
      return {
        ...postStats,
        mediaCount: mediaList.total,
      };
    },
    { request },
  );
}
