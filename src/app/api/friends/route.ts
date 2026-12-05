import { handle } from "@/server/http/handler";
import { getFriendsService } from "@/server/modules/friends";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(() => ({ items: getFriendsService().listPublic() }), {
    request,
  });
}
