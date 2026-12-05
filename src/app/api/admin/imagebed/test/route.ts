import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import {
  getImagebedService,
  testImagebedConnection,
} from "@/server/modules/imagebed";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      await requireAdmin();

      const config = getImagebedService().getRuntimeConfig();
      return testImagebedConnection(config);
    },
    { request },
  );
}
