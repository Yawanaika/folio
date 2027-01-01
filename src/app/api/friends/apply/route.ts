import crypto from "node:crypto";
import { getDb } from "@/server/db/client";
import { getPublicSiteUrl } from "@/server/env";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { getClientIp } from "@/server/http/ip";
import { logError } from "@/server/http/logger";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  createCommentMailerStore,
  getCommentsService,
  signCommentWebhook,
  verifyTurnstileToken,
} from "@/server/modules/comments";
import { applyFriendInput, getFriendsService } from "@/server/modules/friends";
import type { FriendLinkDto } from "@/server/modules/friends/contracts";

export const dynamic = "force-dynamic";

function notifyFriendAppliedAsync(created: FriendLinkDto): void {
  void (async () => {
    try {
      const { assertSafeBotWebhookTarget, getBotService } = await import(
        "@/server/modules/bot"
      );
      const webhook = getBotService().getRuntimeWebhookConfig();
      if (!webhook) return;
      await assertSafeBotWebhookTarget(webhook.url);

      const payload = {
        event: "friend.applied",
        deliveryId: crypto.randomUUID(),
        sentAt: new Date().toISOString(),
        friend: {
          id: created.id,
          name: created.name,
          url: created.url,
          description: created.description,
          rssUrl: created.rssUrl,
          applicantEmail: created.applicantEmail,
        },
        adminUrl: `${getPublicSiteUrl().replace(/\/+$/, "")}/admin/friends`,
      };
      const rawBody = JSON.stringify(payload);
      const ts = Math.floor(Date.now() / 1000);
      const sig = signCommentWebhook(webhook.secret, ts, rawBody);

      await fetch(webhook.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Folio-Event": "friend.applied",
          "X-Folio-Timestamp": String(ts),
          "X-Folio-Signature": sig,
        },
        body: rawBody,
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      });
    } catch (err) {
      logError("Failed to notify bot of friend application", err, {
        friendId: created.id,
      });
    }
  })();
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      enforceRateLimit(request, rateLimits.comment);

      const input = await parseJsonBody(request, applyFriendInput, 16 * 1024);

      const moderation = getCommentsService().getModerationSettings();
      if (moderation.turnstileEnabled && moderation.turnstileSiteKey) {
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

      const created = getFriendsService().submitApplication(input);
      notifyFriendAppliedAsync(created);
      return Response.json(
        {
          id: created.id,
          status: created.status,
          message: "友链申请已提交，审核通过后将展示在本页。",
        },
        { status: 201 },
      );
    },
    { request },
  );
}
