import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateComments } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  batchCommentActionInput,
  getCommentsService,
} from "@/server/modules/comments";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();
      const input = await parseJsonBody(request, batchCommentActionInput);
      const result = getCommentsService().batchAction(input);
      revalidateComments();
      return result;
    },
    { request },
  );
}
