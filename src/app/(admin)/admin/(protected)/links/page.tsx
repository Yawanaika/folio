import { getExternalLinksService } from "@/server/modules/external-links";
import { ExternalLinksAdminClient } from "./ExternalLinksAdminClient";

export const dynamic = "force-dynamic";

export default function AdminExternalLinksPage() {
  const service = getExternalLinksService();
  return (
    <ExternalLinksAdminClient
      initialConfig={service.getMenuConfig()}
      initialItems={service.listAdmin()}
    />
  );
}
