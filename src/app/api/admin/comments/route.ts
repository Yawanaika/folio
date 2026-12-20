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
  notifyCommentReplyEmailAsync,
} from "@/server/modules/comments";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const url = new URL(request.url);
      const rawStatus = url.searchParams.get("status");
      const rawType = url.searchParams.get("targetType");
      const rawAfterId = url.searchParams.get("afterId");
      const rawLimit = url.searchParams.get("limit");
      const excludeAdmin = url.searchParams.get("excludeAdmin") === "1";
      const excludeSpam = url.searchParams.get("excludeSpam") === "1";
      const parsedStatus = rawStatus
        ? commentStatusSchema.safeParse(rawStatus)
        : null;
      const parsedType = rawType
        ? commentTargetTypeSchema.safeParse(rawType)
        : null;
      const parsedAfterId =
        rawAfterId !== null && /^\d+$/.test(rawAfterId)
          ? Number(rawAfterId)
          : undefined;
      const parsedLimit =
        rawLimit !== null && /^\d+$/.test(rawLimit)
          ? Number(rawLimit)
          : undefined;
      return getCommentsService().listAdmin({
        status: parsedStatus?.success ? parsedStatus.data : undefined,
        targetType: parsedType?.success ? parsedType.data : undefined,
        afterId: parsedAfterId,
        excludeAdmin,
        excludeSpam,
        limit: parsedLimit,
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
      notifyCommentReplyEmailAsync(created.id, input.parentId);
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
