import { requireAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getBackupService } from "@/server/modules/backup";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      enforceRateLimit(request, rateLimits.adminTest);
      await requireAdminSession();
      const snapshot = await getBackupService().createDownloadableGzipSnapshot();
      return new Response(new Uint8Array(snapshot.buffer), {
        status: 200,
        headers: {
          "content-type": "application/gzip",
          "content-disposition": `attachment; filename="${snapshot.filename}"`,
          "x-folio-backup-sha256": snapshot.sha256,
          "cache-control": "no-store",
        },
      });
    },
    { request },
  );
}
