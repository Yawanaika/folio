import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateBookmarks } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  createBookmarkInput,
  getBookmarksService,
  resolveBookmarkCreateInput,
} from "@/server/modules/bookmarks";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      return { items: getBookmarksService().listAdmin() };
    },
    { request },
  );
}

export async function POST(request: Request) {
  return handle(
    async () => {
      assertSameOrigin(request);
      assertWritable();
      await requireAdmin();

      const rawInput = await parseJsonBody(request, createBookmarkInput);
      const input = await resolveBookmarkCreateInput(rawInput);
      const created = getBookmarksService().create(input);
      revalidateBookmarks();
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
