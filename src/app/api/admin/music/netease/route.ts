import { requireAdminSession } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateMusic } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getMusicService,
  updateNeteaseSettingsInput,
} from "@/server/modules/music";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      return {
        netease: getMusicService().getNeteaseAdminSettings(),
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

      const input = await parseJsonBody(request, updateNeteaseSettingsInput);
      const saved = getMusicService().saveNeteaseSettings(input);
      revalidateMusic();
      return { netease: saved };
    },
    { request },
  );
}
