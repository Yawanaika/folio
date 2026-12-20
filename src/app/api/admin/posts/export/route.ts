import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getPortabilityService } from "@/server/modules/portability";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const exported = getPortabilityService().exportMarkdownArchive();
      return new Response(new Uint8Array(exported.buffer), {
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
