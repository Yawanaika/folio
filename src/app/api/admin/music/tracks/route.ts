import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateMusic } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  createMusicTrackInput,
  getMusicService,
} from "@/server/modules/music";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const input = await parseJsonBody(request, createMusicTrackInput);
      const created = getMusicService().createTrack(input);
      revalidateMusic();
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
