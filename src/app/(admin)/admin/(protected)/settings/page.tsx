import { requireAdmin } from "@/server/auth/guard";
import { getPublicSiteUrl } from "@/server/env";
import { getAuthService } from "@/server/modules/auth";
import { getPasskeyService } from "@/server/modules/auth/passkey";
import { getBackupService } from "@/server/modules/backup";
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
  const initialTotp = getAuthService().getTotpStatus(admin.id);
  const initialPasskeys = getPasskeyService().listForUser(admin.id);
  const initialBackup = getBackupService().getSettings();
  const oauth = getOAuthService();
  const initialOAuthProviders = oauth.getAllSettings();
  const initialAdminBindings = oauth.listAdminBindings(admin.id);
  const siteUrl = getPublicSiteUrl();
  return (
    <SettingsClient
      initialSite={initialSite}
      initialImagebed={initialImagebed}
      initialBot={initialBot}
      initialTotp={initialTotp}
      initialPasskeys={initialPasskeys}
      initialBackup={initialBackup}
      initialOAuthProviders={initialOAuthProviders}
      initialAdminBindings={initialAdminBindings}
      siteUrl={siteUrl}
    />
  );
}
