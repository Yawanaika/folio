import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateComments } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  adminReplyCommentInput,
  commentStatusSchema,
  commentTargetTypeSchema,
  getCommentsService,
} from "@/server/modules/comments";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const url = new URL(request.url);
      const rawStatus = url.searchParams.get("status");
      const rawType = url.searchParams.get("targetType");
      const parsedStatus = rawStatus
        ? commentStatusSchema.safeParse(rawStatus)
        : null;
      const parsedType = rawType
        ? commentTargetTypeSchema.safeParse(rawType)
        : null;
      return getCommentsService().listAdmin({
        status: parsedStatus?.success ? parsedStatus.data : undefined,
        targetType: parsedType?.success ? parsedType.data : undefined,
      });
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      const admin = await requireAdmin();

      const input = await parseJsonBody(request, adminReplyCommentInput);
      const created = getCommentsService().replyAsAdmin(
        input.parentId,
        input.content,
        admin.displayName || admin.username,
      );
      revalidateComments();
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
