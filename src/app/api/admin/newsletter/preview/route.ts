import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import {
  broadcastNewsletterInput,
  getNewsletterService,
} from "@/server/modules/newsletter";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminTest);
      const input = await parseJsonBody(request, broadcastNewsletterInput);
      return getNewsletterService().previewIssue(input);
    },
    { request },
  );
}
