import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getDigitalGardenHealth } from "@/server/modules/posts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const url = new URL(request.url);
      const staleDaysParam = Number(url.searchParams.get("staleDays"));
      const staleDays =
        Number.isFinite(staleDaysParam) && staleDaysParam >= 1
          ? Math.min(365, Math.floor(staleDaysParam))
          : 30;
      return getDigitalGardenHealth(undefined, { staleDays });
    },
    { request },
  );
}
