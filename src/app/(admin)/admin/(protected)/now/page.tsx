import { getNowService } from "@/server/modules/now";
import { NowAdminClient } from "./NowAdminClient";

export const dynamic = "force-dynamic";

export default function AdminNowPage() {
  const initialConfig = getNowService().get();
  return <NowAdminClient initialConfig={initialConfig} />;
}
