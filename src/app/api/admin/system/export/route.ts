import { z } from "zod";
import { requireAdminSession } from "@/server/auth/guard";
import { getDb } from "@/server/db/client";
import { handle } from "@/server/http/handler";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { exportReadableSiteArchive } from "@/server/modules/backup";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  format: z.enum(["json", "markdown"]).default("json"),
});

export async function GET(request: Request) {
  return handle(
    async () => {
      enforceRateLimit(request, rateLimits.adminTest);
      await requireAdminSession();
      const url = new URL(request.url);
      const { format } = querySchema.parse({
        format: url.searchParams.get("format") ?? undefined,
      });
      const archive = exportReadableSiteArchive(getDb(), format);
      return new Response(new Uint8Array(archive.buffer), {
        status: 200,
        headers: {
          "content-type": archive.contentType,
          "content-disposition": `attachment; filename="${archive.filename}"`,
          "cache-control": "no-store",
        },
      });
    },
    { request },
  );
}
