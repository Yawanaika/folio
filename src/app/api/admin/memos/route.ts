import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateMemos } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { createMemoInput, getMemosService } from "@/server/modules/memos";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const url = new URL(request.url);
      const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
      const size = Math.min(50, Math.max(1, Number(url.searchParams.get("size")) || 30));
      return getMemosService().listAdmin({ page, size });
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

      const input = await parseJsonBody(request, createMemoInput);
      const created = getMemosService().create(input);
      revalidateMemos();
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
