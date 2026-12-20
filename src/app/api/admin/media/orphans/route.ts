import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getMediaService } from "@/server/modules/media";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const items = getMediaService().listOrphans();
      return { total: items.length, items };
    },
    { request },
  );
}
