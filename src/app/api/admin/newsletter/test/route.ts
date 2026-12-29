import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  getNewsletterService,
  sendTestNewsletterInput,
} from "@/server/modules/newsletter";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminTest);
      const input = await parseJsonBody(request, sendTestNewsletterInput);
      return getNewsletterService().sendTestIssue(input);
    },
    { request },
  );
}
