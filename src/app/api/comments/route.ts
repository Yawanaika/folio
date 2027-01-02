import {
  getRequestContentAccessContext,
  hasContentAccess,
} from "@/server/auth/content-unlock";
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
      const rawPage = url.searchParams.get("page");
      const rawSize = url.searchParams.get("size");
      const page = rawPage ? Number(rawPage) : 1;
      const size = rawSize ? Number(rawSize) : 50;
      if (!Number.isInteger(page) || page < 1) {
        throw errors.badRequest("评论页码无效");
      }
      if (!Number.isInteger(size) || size < 1 || size > 100) {
        throw errors.badRequest("每页评论条数无效");
      }
      const commentsService = getCommentsService();
      const targetType = parsedType.data;
      const targetMeta = commentsService.getTargetAccessMeta(
        targetType,
        rawTargetId,
      );
      const isRestrictedTarget =
        (targetType === "post" ||
          targetType === "memo" ||
          targetType === "photo") &&
        targetMeta.exists &&
        targetMeta.visibility !== "public";

      if (isRestrictedTarget) {
        const accessCtx = await getRequestContentAccessContext(request);
        const unlockType = targetType === "photo" ? "album" : targetType;
        const unlockId =
          targetType === "photo"
            ? (targetMeta.accessTargetId ?? rawTargetId)
            : rawTargetId;
        const allowed = hasContentAccess({
          targetType: unlockType,
          id: unlockId,
          visibility: targetMeta.visibility,
          accessPasswordHash: targetMeta.accessPasswordHash,
          context: accessCtx,
        });
        if (!allowed) {
          throw errors.forbidden("请先解锁内容后查看评论");
        }
      }

      const result = commentsService.listPublic(targetType, rawTargetId, {
        page,
        size,
      });
      const moderation = commentsService.getModerationSettings();
      const turnstileSiteKey =
        moderation.turnstileEnabled && moderation.turnstileSiteKey.trim()
          ? moderation.turnstileSiteKey.trim()
          : undefined;
      const body = turnstileSiteKey ? { ...result, turnstileSiteKey } : result;
      if (isRestrictedTarget) {
        return Response.json(body, {
          headers: {
            "Cache-Control": "private, no-store",
            Vary: "Cookie",
          },
        });
      }
      return body;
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
      const [oauthUser, admin, contentAccess] = await Promise.all([
        oauth.userFromRequest(request),
        getAdminSession(),
        getRequestContentAccessContext(request),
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
        contentAccess,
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
