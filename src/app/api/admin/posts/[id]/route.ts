import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { positiveIntParam } from "@/server/http/params";
import { revalidateContent } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import { getPostsService, updatePostInput } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handle(
    async () => {
      await requireAdmin();
      const id = positiveIntParam.parse((await context.params).id);
      return getPostsService().getAdminById(id);
    },
    { request },
  );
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

      const id = positiveIntParam.parse((await context.params).id);
      const input = await parseJsonBody(request, updatePostInput);
      const service = getPostsService();
      const prevSlug =
        input.slug !== undefined ? service.getAdminById(id).slug : undefined;
      const updated = service.update(id, input);
      revalidateContent(updated.slug);
      if (prevSlug && prevSlug !== updated.slug) {
        revalidateContent(prevSlug);
      }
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

      const id = positiveIntParam.parse((await context.params).id);
      const { slug } = getPostsService().delete(id);
      revalidateContent(slug);
      return { ok: true, id };
    },
    { request },
  );
}
