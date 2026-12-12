import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { parsePositiveIntId } from "@/server/http/params";
import { revalidateBookmarks } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getBookmarksService,
  resolveBookmarkUpdateInput,
  updateBookmarkInput,
} from "@/server/modules/bookmarks";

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
      const bookmarkId = parsePositiveIntId(id, "无效的书签 ID");
      const rawInput = await parseJsonBody(request, updateBookmarkInput);
      const service = getBookmarksService();
      const existing = service.getById(bookmarkId);
      const input = await resolveBookmarkUpdateInput(existing, rawInput);
      const updated = service.update(bookmarkId, input);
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
      getBookmarksService().delete(parsePositiveIntId(id, "无效的书签 ID"));
      revalidateBookmarks();
      return { deleted: true };
    },
    { request },
  );
}
