import { getPublicSiteUrl } from "@/server/env";
import { handle } from "@/server/http/handler";
import { buildVisitorKey, isBotUserAgent } from "@/server/http/ip";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  detectDeviceType,
  extractReferrerHost,
  getReactionsService,
} from "@/server/modules/reactions";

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
      let rawReferrer = "";
      try {
        const body = (await request.json()) as {
          path?: unknown;
          referrer?: unknown;
        };
        if (typeof body?.path === "string" && body.path.startsWith("/")) {
          path = body.path;
        }
        if (typeof body?.referrer === "string") {
          rawReferrer = body.referrer;
        }
      } catch {
        // Default to "/" if body is empty
      }

      if (path.startsWith("/admin") || path.startsWith("/api")) {
        const stats = service.getSiteViewStats();
        return { ...stats, counted: false };
      }

      let ownHost = "";
      try {
        ownHost = new URL(getPublicSiteUrl()).hostname;
      } catch {
        ownHost = "";
      }

      const visitorKey = buildVisitorKey(request);
      const referrerHost = extractReferrerHost(rawReferrer, ownHost);
      const deviceType = detectDeviceType(request.headers.get("user-agent"));
      return service.recordSiteView(path, visitorKey, new Date(), {
        referrerHost,
        deviceType,
      });
    },
    { request },
  );
}
