import { z } from "zod";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getBooksService } from "@/server/modules/books";

export const dynamic = "force-dynamic";

const isbnBody = z.object({
  isbn: z.string().trim().min(10).max(32),
});

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      await requireAdmin();
      enforceRateLimit(request, rateLimits.adminWrite);
      const { isbn } = await parseJsonBody(request, isbnBody, 4 * 1024);
      return getBooksService().lookupIsbn(isbn);
    },
    { request },
  );
}
