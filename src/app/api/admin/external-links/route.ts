import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateSiteSettings } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  createExternalLinkInput,
  externalLinksMenuConfigSchema,
  getExternalLinksService,
} from "@/server/modules/external-links";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      const service = getExternalLinksService();
      return {
        config: service.getMenuConfig(),
        items: service.listAdmin(),
      };
    },
    { request },
  );
}

export async function PUT(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdminSession();

      const input = await parseJsonBody(request, externalLinksMenuConfigSchema);
      const config = getExternalLinksService().saveMenuConfig(input);
      revalidateSiteSettings();
      return { config };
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

      const input = await parseJsonBody(request, createExternalLinkInput);
      const created = getExternalLinksService().create(input);
      revalidateSiteSettings();
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
