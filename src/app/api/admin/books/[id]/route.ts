import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { getBooksService, updateBookInput } from "@/server/modules/books";

export const dynamic = "force-dynamic";

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw errors.badRequest("无效的书籍 ID");
  }
  return n;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();
      enforceRateLimit(request, rateLimits.adminWrite);
      const { id } = await context.params;
      const input = await parseJsonBody(request, updateBookInput);
      return getBooksService().update(parseId(id), input);
    },
    { request },
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();
      enforceRateLimit(request, rateLimits.adminWrite);
      const { id } = await context.params;
      getBooksService().delete(parseId(id));
      return { ok: true };
    },
    { request },
  );
}
