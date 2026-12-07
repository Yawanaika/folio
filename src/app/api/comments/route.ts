import { getAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { buildVisitorKey } from "@/server/http/ip";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateComments } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  commentTargetTypeSchema,
  createCommentInput,
  getCommentsService,
} from "@/server/modules/comments";
import { getGithubAuthService } from "@/server/modules/github-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const url = new URL(request.url);
      const parsedType = commentTargetTypeSchema.safeParse(
        url.searchParams.get("targetType") ?? "guestbook",
      );
      if (!parsedType.success) {
        throw errors.badRequest("评论目标类型无效");
      }
      const rawTargetId = Number(url.searchParams.get("targetId") ?? "0");
      if (!Number.isInteger(rawTargetId) || rawTargetId < 0) {
        throw errors.badRequest("评论目标 ID 无效");
      }
      return getCommentsService().listPublic(parsedType.data, rawTargetId);
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.comment);

      const input = await parseJsonBody(request, createCommentInput);
      const githubAuth = getGithubAuthService();
      const [githubUser, admin] = await Promise.all([
        githubAuth.userFromRequest(request),
        getAdminSession(),
      ]);
      const result = getCommentsService().createPublic(input, {
        visitorKey: buildVisitorKey(request),
        isAdmin: Boolean(admin),
        adminName: admin ? admin.displayName || admin.username : undefined,
        githubUser,
        requireGithubAuth: githubAuth.isConfigured(),
      });
      revalidateComments();
      return Response.json(result, { status: 201 });
    },
    { request },
  );
}
