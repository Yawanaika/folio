import { z } from "zod";
import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { enforceRateLimit, rateLimits } from "@/server/http/rate-limit";
import { assertWritable } from "@/server/http/write-guard";
import {
  getLastDeadLinkReport,
  runDeadLinkScan,
} from "@/server/modules/bookmarks";

export const dynamic = "force-dynamic";

const scanLinksInput = z.object({
  scope: z.enum(["all", "bookmarks", "posts"]).optional().default("all"),
  maxUrls: z.coerce.number().int().min(1).max(300).optional().default(150),
});

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      return { report: getLastDeadLinkReport() };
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
      enforceRateLimit(request, rateLimits.adminTest);
      const input = await parseJsonBody(request, scanLinksInput);
      const report = await runDeadLinkScan(undefined, {
        scope: input.scope,
        maxUrls: input.maxUrls,
        persist: true,
        signal: request.signal,
        deadlineMs: 45_000,
      });
      return { report };
    },
    { request },
  );
}
