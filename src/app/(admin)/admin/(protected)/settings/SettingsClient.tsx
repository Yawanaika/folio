"use client";

import { useState } from "react";
import type { TotpStatusDto } from "@/server/modules/auth/contracts";
import type { PasskeyDto } from "@/server/modules/auth/passkey";
import type { R2BackupSettingsView } from "@/server/modules/backup/contracts";
import type { BotSettingsView } from "@/server/modules/bot/contracts";
import type { ImagebedSettingsView } from "@/server/modules/imagebed/contracts";
import type {
  OAuthAdminBindingDto,
  OAuthProviderSettingsView,
} from "@/server/modules/oauth/contracts";
import type {
  HeroSocialItem,
  PublicSiteSettings,
} from "@/server/modules/settings/contracts";
import {
  AdminNoticeBanner,
  type AdminNotice,
} from "../../_components/AdminNoticeBanner";
import { BackupAndPortabilityCard } from "./BackupAndPortabilityCard";
import { BotSettingsCard } from "./BotSettingsCard";
import { HeroSettingsCard } from "./HeroSettingsCard";
import { ImagebedSettingsCard } from "./ImagebedSettingsCard";
import { NavTabsSettingsCard } from "./NavTabsSettingsCard";
import { OAuthSettingsPanel } from "./OAuthSettingsPanel";
import { PasskeySettingsCard } from "./PasskeySettingsCard";
import { SecurityTwoFactorCard } from "./SecurityTwoFactorCard";
import { ShareCardSettings } from "./ShareCardSettings";
import { SiteIdentityAndPasswordCards } from "./SiteIdentityAndPasswordCards";

interface SettingsClientProps {
  initialSite: PublicSiteSettings;
  initialImagebed: ImagebedSettingsView;
  initialBot: BotSettingsView;
  initialTotp: TotpStatusDto;
  initialPasskeys: PasskeyDto[];
  initialBackup: R2BackupSettingsView;
  initialOAuthProviders: OAuthProviderSettingsView[];
  initialAdminBindings: OAuthAdminBindingDto[];
  siteUrl: string;
}

export function SettingsClient({
  initialSite,
  initialImagebed,
  initialBot,
  initialTotp,
  initialPasskeys,
  initialBackup,
  initialOAuthProviders,
  initialAdminBindings,
  siteUrl,
}: SettingsClientProps) {
  const [notice, setNotice] = useState<AdminNotice>(null);

  // Shared live-preview fields bridged across Hero, Identity, and Share cards
  const [siteTitle, setSiteTitle] = useState(initialSite.title);
  const [tabTitle, setTabTitle] = useState(initialSite.tabTitle);
  const [favicon, setFavicon] = useState(initialSite.favicon);
  const [siteSubtitle, setSiteSubtitle] = useState(initialSite.subtitle);
  const [heroBio, setHeroBio] = useState(initialSite.hero.bio);
  const [heroAvatar, setHeroAvatar] = useState(initialSite.hero.avatar);
  const [heroSocials, setHeroSocials] = useState<HeroSocialItem[]>(
    initialSite.hero.socials,
  );

  return (
    <div>
      <header className="admin-header">
        <div>
          <h1 className="admin-title">站点与图床设置</h1>
          <p className="admin-subtitle">
            自定义网站浏览器标签页图标与名称、顶部导航栏 Tab、自建图床及管理员密码
          </p>
        </div>
      </header>

      <AdminNoticeBanner
        notice={notice}
        onDismiss={() => setNotice(null)}
        sticky
      />

      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <HeroSettingsCard
          initialHero={initialSite.hero}
          siteTitle={siteTitle}
          siteSubtitle={siteSubtitle}
          heroBio={heroBio}
          heroAvatar={heroAvatar}
          heroSocials={heroSocials}
          onHeroBioChange={setHeroBio}
          onHeroAvatarChange={setHeroAvatar}
          onHeroSocialsChange={setHeroSocials}
          onNotice={setNotice}
        />

        <NavTabsSettingsCard
          initialNavTabs={initialSite.navTabs}
          onNotice={setNotice}
        />

        <SiteIdentityAndPasswordCards
          initialSite={initialSite}
          siteTitle={siteTitle}
          tabTitle={tabTitle}
          favicon={favicon}
          siteSubtitle={siteSubtitle}
          onSiteTitleChange={setSiteTitle}
          onTabTitleChange={setTabTitle}
          onFaviconChange={setFavicon}
          onSiteSubtitleChange={setSiteSubtitle}
          onNotice={setNotice}
        />

        <ShareCardSettings
          initialSite={initialSite}
          siteUrl={siteUrl}
          siteTitle={siteTitle}
          tabTitle={tabTitle}
          siteSubtitle={siteSubtitle}
          favicon={favicon}
          heroBio={heroBio}
          heroAvatar={heroAvatar}
          heroSocials={heroSocials}
          onNotice={setNotice}
        />

        <OAuthSettingsPanel
          initialProviders={initialOAuthProviders}
          initialBindings={initialAdminBindings}
          onNotice={setNotice}
        />

        <ImagebedSettingsCard
          initialImagebed={initialImagebed}
          onNotice={setNotice}
        />

        <BotSettingsCard initialBot={initialBot} onNotice={setNotice} />

        <SecurityTwoFactorCard initialStatus={initialTotp} onNotice={setNotice} />

        <PasskeySettingsCard
          initialItems={initialPasskeys}
          onNotice={setNotice}
        />

        <BackupAndPortabilityCard
          initialBackup={initialBackup}
          onNotice={setNotice}
        />
      </div>
    </div>
  );
}
