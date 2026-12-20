import { getDb } from "@/server/db/client";
import { getAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { buildVisitorKey, getClientIp } from "@/server/http/ip";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { revalidateComments } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  commentTargetTypeSchema,
  createCommentInput,
  createCommentMailerStore,
  getCommentsService,
  notifyCommentCreatedAsync,
  notifyCommentReplyEmailAsync,
  verifyTurnstileToken,
} from "@/server/modules/comments";
import { getOAuthService } from "@/server/modules/oauth";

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
      const commentsService = getCommentsService();
      const result = commentsService.listPublic(parsedType.data, rawTargetId);
      const moderation = commentsService.getModerationSettings();
      const turnstileSiteKey =
        moderation.turnstileEnabled && moderation.turnstileSiteKey.trim()
          ? moderation.turnstileSiteKey.trim()
          : undefined;
      return turnstileSiteKey ? { ...result, turnstileSiteKey } : result;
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
      const oauth = getOAuthService();
      const commentsService = getCommentsService();
      const [oauthUser, admin] = await Promise.all([
        oauth.userFromRequest(request),
        getAdminSession(),
      ]);
      const moderation = commentsService.getModerationSettings();
      const hasEnabledOAuth = oauth.listEnabledProviders().length > 0;
      const requireOAuthAuth = hasEnabledOAuth && !moderation.allowGuestComments;

      if (!admin && moderation.turnstileEnabled && moderation.turnstileSiteKey) {
        const secretKey = createCommentMailerStore(
          getDb(),
        ).getRuntimeTurnstileSecret();
        if (secretKey) {
          await verifyTurnstileToken({
            secretKey,
            token: input.turnstileToken ?? "",
            remoteIp: getClientIp(request),
          });
        }
      }

      const result = commentsService.createPublic(input, {
        visitorKey: buildVisitorKey(request),
        isAdmin: Boolean(admin),
        adminName: admin ? admin.displayName || admin.username : undefined,
        oauthUser,
        requireOAuthAuth,
      });
      revalidateComments();
      notifyCommentCreatedAsync(result.comment.id);
      if (input.parentId && result.status === "approved") {
        notifyCommentReplyEmailAsync(result.comment.id, input.parentId);
      }
      return Response.json(result, { status: 201 });
    },
    { request },
  );
}
