import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { computeTextMetrics, renderMarkdownWithToc } from "@/server/markdown";
import { createPublicMediaRewriter } from "@/server/modules/imagebed/public-url";

export const dynamic = "force-dynamic";

const previewInput = z.object({
  markdown: z.string().max(2_000_000).default(""),
});

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      enforceRateLimit(request, rateLimits.markdownPreview);
      await requireAdmin();

      const { markdown } = await parseJsonBody(request, previewInput);
      const rendered = await renderMarkdownWithToc(
        markdown,
        undefined,
        createPublicMediaRewriter(getDb()),
      );
      const metrics = computeTextMetrics(markdown);
      return { ...rendered, ...metrics };
    },
    { request },
  );
}
