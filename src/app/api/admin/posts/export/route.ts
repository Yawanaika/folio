import { Readable } from "node:stream";
import { requireAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getPortabilityService } from "@/server/modules/portability";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminTest);
      const exported = getPortabilityService().exportMarkdownArchiveStream();
      const webStream = Readable.toWeb(
        exported.stream,
      ) as ReadableStream<Uint8Array>;
      return new Response(webStream, {
        status: 200,
        headers: {
          "content-type": "application/gzip",
          "content-disposition": `attachment; filename="${exported.filename}"`,
          "x-folio-export-count": String(exported.count),
          "cache-control": "no-store",
        },
      });
    },
    { request },
  );
}
