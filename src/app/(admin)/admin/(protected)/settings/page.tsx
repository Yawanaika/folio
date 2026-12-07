import { getPublicSiteUrl } from "@/server/env";
import { getGithubAuthService } from "@/server/modules/github-auth";
import { getImagebedService } from "@/server/modules/imagebed";
import { getSettingsService } from "@/server/modules/settings";
import { SettingsClient } from "./SettingsClient";

export const dynamic = "force-dynamic";

export default function AdminSettingsPage() {
  const initialSite = getSettingsService().getPublic();
  const initialImagebed = getImagebedService().getSettings();
  const initialGithubOAuth = getGithubAuthService().getSettings();
  const siteUrl = getPublicSiteUrl();
  return (
    <SettingsClient
      initialSite={initialSite}
      initialImagebed={initialImagebed}
      initialGithubOAuth={initialGithubOAuth}
      siteUrl={siteUrl}
    />
  );
}
