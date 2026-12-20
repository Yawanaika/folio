import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateContent } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getPortabilityService,
  importMarkdownInput,
} from "@/server/modules/portability";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();
      const input = await parseJsonBody(
        request,
        importMarkdownInput,
        10 * 1024 * 1024,
      );
      const summary = getPortabilityService().importMarkdown(input);
      revalidateContent();
      return summary;
    },
    { request },
  );
}
