import { getPublicSiteUrl } from "@/server/env";
import { CaptureAdminClient } from "./CaptureAdminClient";

export const dynamic = "force-dynamic";

export default async function AdminCapturePage({
  searchParams,
}: {
  searchParams: Promise<{
    mode?: string;
    url?: string;
    title?: string;
    text?: string;
  }>;
}) {
  const sp = await searchParams;
  const siteUrl = getPublicSiteUrl();
  const initialMode = sp.mode === "memo" ? "memo" : "bookmark";
  return (
    <CaptureAdminClient
      siteUrl={siteUrl}
      initialMode={initialMode}
      initialUrl={typeof sp.url === "string" ? sp.url : ""}
      initialTitle={typeof sp.title === "string" ? sp.title : ""}
      initialText={typeof sp.text === "string" ? sp.text : ""}
    />
  );
}
