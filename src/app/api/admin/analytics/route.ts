import { requireAdmin } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getReactionsService } from "@/server/modules/reactions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdmin();
      const url = new URL(request.url);
      const rawDays = Number(url.searchParams.get("days") || "14");
      const days = Number.isFinite(rawDays) ? rawDays : 14;
      return getReactionsService().getAnalyticsSummary(days);
    },
    { request },
  );
}
