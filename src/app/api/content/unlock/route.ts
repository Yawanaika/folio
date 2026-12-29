import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import {
  buildContentUnlockCookieHeader,
  CONTENT_UNLOCK_COOKIE,
  makeUnlockGrantKey,
  verifyContentPasswordSync,
} from "@/server/auth/content-unlock";
import { readCookieFromRequest } from "@/server/auth/cookies";
import { getDb } from "@/server/db/client";
import { album, memo, post } from "@/server/db/schema";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

const unlockBodySchema = z.object({
  targetType: z.enum(["post", "memo", "album"]),
  targetId: z.coerce.number().int().positive(),
  password: z.string().trim().min(1, "请输入暗号").max(128),
});

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      enforceRateLimit(request, rateLimits.login);

      const input = await parseJsonBody(request, unlockBodySchema, 8 * 1024);
      const db = getDb();

      let passwordHash = "";
      if (input.targetType === "post") {
        const row = db
          .select({
            id: post.id,
            status: post.status,
            visibility: post.visibility,
            accessPasswordHash: post.accessPasswordHash,
          })
          .from(post)
          .where(eq(post.id, input.targetId))
          .get();
        if (!row || row.status !== "published") {
          throw errors.notFound("目标内容不存在");
        }
        if (row.visibility !== "password") {
          return { unlocked: true };
        }
        if (!row.accessPasswordHash) {
          throw errors.forbidden("该内容访问暗号配置异常，暂不可解锁");
        }
        passwordHash = row.accessPasswordHash;
      } else if (input.targetType === "memo") {
        const row = db
          .select({
            id: memo.id,
            isPublic: memo.isPublic,
            visibility: memo.visibility,
            accessPasswordHash: memo.accessPasswordHash,
          })
          .from(memo)
          .where(eq(memo.id, input.targetId))
          .get();
        if (!row || !row.isPublic) {
          throw errors.notFound("目标动态不存在");
        }
        if (row.visibility !== "password") {
          return { unlocked: true };
        }
        if (!row.accessPasswordHash) {
          throw errors.forbidden("该内容访问暗号配置异常，暂不可解锁");
        }
        passwordHash = row.accessPasswordHash;
      } else {
        const row = db
          .select({
            id: album.id,
            isPublic: album.isPublic,
            visibility: album.visibility,
            accessPasswordHash: album.accessPasswordHash,
          })
          .from(album)
          .where(eq(album.id, input.targetId))
          .get();
        if (!row || !row.isPublic) {
          throw errors.notFound("目标相册不存在");
        }
        if (row.visibility !== "password") {
          return { unlocked: true };
        }
        if (!row.accessPasswordHash) {
          throw errors.forbidden("该内容访问暗号配置异常，暂不可解锁");
        }
        passwordHash = row.accessPasswordHash;
      }

      if (!verifyContentPasswordSync(input.password, passwordHash)) {
        throw errors.forbidden("暗号不正确，请再试一次");
      }

      const grantKey = makeUnlockGrantKey(
        input.targetType,
        input.targetId,
        passwordHash,
      );
      const existingCookie = readCookieFromRequest(
        request,
        CONTENT_UNLOCK_COOKIE,
      );
      const cookieHeader = buildContentUnlockCookieHeader(
        existingCookie,
        grantKey,
      );

      return NextResponse.json(
        { unlocked: true },
        {
          headers: {
            "Set-Cookie": cookieHeader,
            "Cache-Control": "no-store",
          },
        },
      );
    },
    { request },
  );
}
