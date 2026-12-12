import { positiveIntParam } from "@/server/http/params";
import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateFriends } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  getFriendsService,
  updateFriendInput,
} from "@/server/modules/friends";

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

      const id = positiveIntParam.parse((await context.params).id);
      const input = await parseJsonBody(request, updateFriendInput);
      const updated = getFriendsService().update(id, input);
      revalidateFriends();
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
      getFriendsService().delete(id);
      revalidateFriends();
      return { ok: true, id };
    },
    { request },
  );
}
