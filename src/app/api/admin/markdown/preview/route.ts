import { z } from "zod";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { computeTextMetrics, renderMarkdownWithToc } from "@/server/markdown";

export const dynamic = "force-dynamic";

const previewInput = z.object({
  markdown: z.string().max(2_000_000).default(""),
});

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      await requireAdmin();

      const { markdown } = await parseJsonBody(request, previewInput);
      const rendered = await renderMarkdownWithToc(markdown);
      const metrics = computeTextMetrics(markdown);
      return { ...rendered, ...metrics };
    },
    { request },
  );
}
