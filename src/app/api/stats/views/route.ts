import { handle } from "@/server/http/handler";
import { buildVisitorKey, isBotUserAgent } from "@/server/http/ip";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { getReactionsService } from "@/server/modules/reactions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      return getReactionsService().getSiteViewStats();
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.view);

      const service = getReactionsService();
      if (isBotUserAgent(request)) {
        const stats = service.getSiteViewStats();
        return { ...stats, counted: false };
      }

      let path = "/";
      try {
        const body = (await request.json()) as { path?: unknown };
        if (typeof body?.path === "string" && body.path.startsWith("/")) {
          path = body.path;
        }
      } catch {
        // Default to "/" if body is empty
      }

      if (path.startsWith("/admin") || path.startsWith("/api")) {
        const stats = service.getSiteViewStats();
        return { ...stats, counted: false };
      }

      const visitorKey = buildVisitorKey(request);
      return service.recordSiteView(path, visitorKey);
    },
    { request },
  );
}
