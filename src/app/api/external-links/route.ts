import { handle } from "@/server/http/handler";
import { getExternalLinksService } from "@/server/modules/external-links";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(() => getExternalLinksService().getPublicMenu(), { request });
}
