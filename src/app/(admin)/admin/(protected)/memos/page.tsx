import { getMemosService } from "@/server/modules/memos";
import { MemosAdminClient } from "./MemosAdminClient";

export const dynamic = "force-dynamic";

export default function AdminMemosPage() {
  const initialData = getMemosService().listAdmin({ page: 1, size: 20 });
  return <MemosAdminClient initialData={initialData} />;
}
