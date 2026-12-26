import { handle } from "@/server/http/handler";
import { getFriendsService } from "@/server/modules/friends";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      const { searchParams } = new URL(request.url);
      const limit = Number(searchParams.get("limit")) || 30;
      return { items: getFriendsService().listPublicFeed(limit) };
    },
    { request },
  );
}
