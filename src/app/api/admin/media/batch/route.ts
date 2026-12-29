import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateMediaProtection } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { batchMediaInput, getMediaService } from "@/server/modules/media";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();

      const input = await parseJsonBody(request, batchMediaInput);
      const result = await getMediaService().batch(input);
      if (result.affected > 0) {
        revalidateMediaProtection();
      }
      return result;
    },
    { request },
  );
}
