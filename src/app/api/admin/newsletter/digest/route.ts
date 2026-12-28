import { requireAdminSession } from "@/server/auth/guard";
import { handle } from "@/server/http/handler";
import { getNewsletterService } from "@/server/modules/newsletter";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      const url = new URL(request.url);
      const days = Number(url.searchParams.get("days")) || 30;
      return getNewsletterService().generateMonthlyDigest(days);
    },
    { request },
  );
}
