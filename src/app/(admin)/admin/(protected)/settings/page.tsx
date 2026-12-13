import { requireAdmin } from "@/server/auth/guard";
import { getPublicSiteUrl } from "@/server/env";
import { getBotService } from "@/server/modules/bot";
import { getImagebedService } from "@/server/modules/imagebed";
import { getOAuthService } from "@/server/modules/oauth";
import { getSettingsService } from "@/server/modules/settings";
import { SettingsClient } from "./SettingsClient";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const admin = await requireAdmin();
  const initialSite = getSettingsService().getPublic();
  const initialImagebed = getImagebedService().getSettings();
  const initialBot = getBotService().getSettings();
  const oauth = getOAuthService();
  const initialOAuthProviders = oauth.getAllSettings();
  const initialAdminBindings = oauth.listAdminBindings(admin.id);
  const siteUrl = getPublicSiteUrl();
  return (
    <SettingsClient
      initialSite={initialSite}
      initialImagebed={initialImagebed}
      initialBot={initialBot}
      initialOAuthProviders={initialOAuthProviders}
      initialAdminBindings={initialAdminBindings}
      siteUrl={siteUrl}
    />
  );
}
