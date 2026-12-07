import { handle } from "@/server/http/handler";
import { getNowService } from "@/server/modules/now";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      return getNowService().get();
    },
    { request },
  );
}
