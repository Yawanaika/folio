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
      const url = new URL(request.url);
      const format = url.searchParams.get("format") === "json" ? "json" : "html";
      const exported = getPortabilityService().exportBookmarks(format);
      return new Response(exported.body, {
        status: 200,
        headers: {
          "content-type": exported.contentType,
          "content-disposition": `attachment; filename="${exported.filename}"`,
          "cache-control": "no-store",
        },
      });
    },
    { request },
  );
}
