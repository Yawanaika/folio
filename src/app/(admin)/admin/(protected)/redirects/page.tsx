import { getRedirectsService } from "@/server/modules/redirects";
import { RedirectsAdminClient } from "./RedirectsAdminClient";

export const dynamic = "force-dynamic";

export default async function AdminRedirectsPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string }>;
}) {
  const sp = await searchParams;
  const initialItems = getRedirectsService().listAdmin();
  const initialSource = typeof sp.source === "string" ? sp.source : "";
  return (
    <RedirectsAdminClient
      initialItems={initialItems}
      initialSource={initialSource}
    />
  );
}
