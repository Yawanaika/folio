import { requireAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { getNewsletterService } from "@/server/modules/newsletter";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminTest);
      const { filename, csv } = getNewsletterService().exportSubscribersCsv();
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    },
    { request },
  );
}
