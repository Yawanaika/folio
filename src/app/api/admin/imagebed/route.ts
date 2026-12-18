import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import {
  revalidateMediaProtection,
  revalidateSiteSettings,
} from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getImagebedService,
  imagebedSettingsInput,
} from "@/server/modules/imagebed";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      return getImagebedService().getSettings();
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

      const input = await parseJsonBody(request, imagebedSettingsInput);
      const saved = getImagebedService().saveSettings(input);
      revalidateMediaProtection();
      revalidateSiteSettings();
      return saved;
    },
    { request },
  );
}
