import { requireAdminSession } from "@/server/auth/guard";
import { parseSearchParams } from "@/server/http/body";
import { handle } from "@/server/http/handler";
import { auditListQuery, getAuditService } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(
    async () => {
      await requireAdminSession();
      const query = parseSearchParams(request, auditListQuery);
      return getAuditService().list(query);
    },
    { request },
  );
}
