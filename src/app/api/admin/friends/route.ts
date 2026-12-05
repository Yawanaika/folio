import { requireAdmin } from "@/server/auth/guard";
import { parseJsonBody } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { assertSameOrigin } from "@/server/http/origin";
import { revalidateFriends } from "@/server/http/revalidate";
import { assertWritable } from "@/server/http/write-guard";
import {
  createFriendInput,
  getFriendsService,
} from "@/server/modules/friends";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      return { items: getFriendsService().listAdmin() };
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

      const input = await parseJsonBody(request, createFriendInput);
      const created = getFriendsService().create(input);
      revalidateFriends();
      return Response.json(created, { status: 201 });
    },
    { request },
  );
}
