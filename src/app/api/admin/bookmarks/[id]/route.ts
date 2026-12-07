import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { errors } from "@/server/http/errors";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateBookmarks } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getBookmarksService,
  updateBookmarkInput,
} from "@/server/modules/bookmarks";

export const dynamic = "force-dynamic";

function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw errors.badRequest("无效的书签 ID");
  }
  return id;
}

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
      const input = await parseJsonBody(request, updateBookmarkInput);
      const updated = getBookmarksService().update(parseId(id), input);
      revalidateBookmarks();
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
      getBookmarksService().delete(parseId(id));
      revalidateBookmarks();
      return { deleted: true };
    },
    { request },
  );
}
