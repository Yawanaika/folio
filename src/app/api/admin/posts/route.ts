import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody, parseSearchParams } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateContent } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  adminPostListQuery,
  createPostInput,
  getPostsService,
} from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const query = parseSearchParams(request, adminPostListQuery);
      return getPostsService().listAdmin(query);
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

      const input = await parseJsonBody(request, createPostInput);
      const created = getPostsService().create(input);
      revalidateContent(created.slug);
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
