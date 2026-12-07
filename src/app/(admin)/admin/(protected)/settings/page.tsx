import { getPublicSiteUrl } from "@/server/env";
import { getImagebedService } from "@/server/modules/imagebed";
import { getSettingsService } from "@/server/modules/settings";
import { SettingsClient } from "./SettingsClient";

export const dynamic = "force-dynamic";

export default function AdminSettingsPage() {
  const initialSite = getSettingsService().getPublic();
  const initialImagebed = getImagebedService().getSettings();
  const siteUrl = getPublicSiteUrl();
  return (
    <SettingsClient
      initialSite={initialSite}
      initialImagebed={initialImagebed}
      siteUrl={siteUrl}
    />
  );
}
