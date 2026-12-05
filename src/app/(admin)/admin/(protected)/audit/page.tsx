import { getAuditService } from "@/server/modules/audit";
import { AuditClient } from "./AuditClient";

export const dynamic = "force-dynamic";

export default function AdminAuditPage() {
  const initialData = getAuditService().list({ page: 1, size: 30 });
  return <AuditClient initialData={initialData} />;
}
