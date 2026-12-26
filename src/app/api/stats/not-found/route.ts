import { z } from "zod";
import { getPublicSiteUrl } from "@/server/env";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { isBotUserAgent } from "@/server/http/ip";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import { extractReferrerHost } from "@/server/modules/reactions";
import { getRedirectsService } from "@/server/modules/redirects";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  path: z.string().trim().min(1).max(300),
  referrer: z.string().max(1000).optional().default(""),
});

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.view);
      if (isBotUserAgent(request)) {
        return { recorded: false };
      }
      const input = await parseJsonBody(request, bodySchema, 4 * 1024);
      let ownHost = "";
      try {
        ownHost = new URL(getPublicSiteUrl()).hostname;
      } catch {
        ownHost = "";
      }
      const referrerHost = extractReferrerHost(input.referrer, ownHost);
      getRedirectsService().recordNotFound(input.path, referrerHost);
      return { recorded: true };
    },
    { request },
  );
}
