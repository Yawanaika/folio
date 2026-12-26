import { handle } from "@/server/http/handler";
import { getSeriesService } from "@/server/modules/series";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => ({ items: getSeriesService().listPublic() }),
    { request },
  );
}
