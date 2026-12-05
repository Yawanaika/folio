import { handle } from "@/server/http/handler";
import { getSettingsService } from "@/server/modules/settings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(() => getSettingsService().getPublic(), { request });
}
