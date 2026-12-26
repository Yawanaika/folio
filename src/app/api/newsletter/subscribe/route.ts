import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  getNewsletterService,
  subscribeNewsletterInput,
} from "@/server/modules/newsletter";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.comment);
      const input = await parseJsonBody(request, subscribeNewsletterInput, 4 * 1024);
      return getNewsletterService().subscribe(input);
    },
    { request },
  );
}
