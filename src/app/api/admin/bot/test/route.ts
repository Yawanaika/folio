import { requireAdminSession } from "@/server/auth/guard";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import {
  getBotService,
  testBotWebhookConnection,
} from "@/server/modules/bot";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      enforceRateLimit(request, rateLimits.adminTest);
      await requireAdminSession();

      const config = getBotService().getRuntimeWebhookConfig();
      if (!config) {
        throw errors.badRequest(
          "请先启用 Bot 联动与评论推送，并保存 Webhook 地址及签名密钥后再测试",
        );
      }
      return testBotWebhookConnection(config);
    },
    { request },
  );
}
