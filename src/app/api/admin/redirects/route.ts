import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  createRedirectInput,
  getRedirectsService,
} from "@/server/modules/redirects";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      return { items: getRedirectsService().listAdmin() };
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();
      enforceRateLimit(request, rateLimits.adminWrite);
      const input = await parseJsonBody(request, createRedirectInput);
      return getRedirectsService().create(input);
    },
    { request },
  );
}
