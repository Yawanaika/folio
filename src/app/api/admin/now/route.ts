import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateNow } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getNowService, nowPageConfigSchema } from "@/server/modules/now";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      return getNowService().get();
    },
    { request },
  );
}

export async function PUT(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const input = await parseJsonBody(request, nowPageConfigSchema);
      const saved = getNowService().save(input);
      revalidateNow();
      return saved;
    },
    { request },
  );
}
