import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { parsePositiveIntId } from "@/server/http/params";
import { revalidateMusic } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getMusicService,
  updateMusicPlaylistInput,
} from "@/server/modules/music";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const { id } = await context.params;
      const input = await parseJsonBody(request, updateMusicPlaylistInput);
      const updated = getMusicService().updatePlaylist(parsePositiveIntId(id, "无效的歌单 ID"), input);
      revalidateMusic();
      return updated;
    },
    { request },
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const { id } = await context.params;
      getMusicService().deletePlaylist(parsePositiveIntId(id, "无效的歌单 ID"));
      revalidateMusic();
      return { deleted: true };
    },
    { request },
  );
}
