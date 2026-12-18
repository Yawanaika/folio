import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateSiteSettings } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getSettingsService,
  upsertSettingsInput,
} from "@/server/modules/settings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      return { items: getSettingsService().listAll() };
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

      const input = await parseJsonBody(request, upsertSettingsInput);
      const items = getSettingsService().upsertMany(input);
      revalidateSiteSettings();
      return { items };
    },
    { request },
  );
}
