import { requireAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  revalidateBookmarks,
  revalidateContent,
  revalidateFriends,
  revalidateMemos,
  revalidatePhotos,
  revalidateTaxonomy,
} from "@/server/http/revalidate";
import { runOnlineReconcile } from "@/server/modules/backup";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.adminTest);
      await requireAdminSession();
      const result = runOnlineReconcile();
      revalidateContent();
      revalidateTaxonomy();
      revalidatePhotos();
      revalidateMemos();
      revalidateFriends();
      revalidateBookmarks();
      return { ok: true, ...result };
    },
    { request },
  );
}
