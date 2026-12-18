import { requireAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import {
  getImagebedService,
  testImagebedConnection,
} from "@/server/modules/imagebed";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      enforceRateLimit(request, rateLimits.adminTest);
      await requireAdminSession();

      const config = getImagebedService().getRuntimeConfig();
      return testImagebedConnection(config);
    },
    { request },
  );
}
