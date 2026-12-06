import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getPublicSiteUrl } from "@/server/env";
import { getExternalLinksService } from "@/server/modules/external-links";
import {
  DEFAULT_EXTERNAL_LINKS_MENU_CONFIG,
  type PublicExternalLinksView,
} from "@/server/modules/external-links/contracts";
import { getSettingsService } from "@/server/modules/settings";
import {
  DEFAULT_HOME_HERO,
  DEFAULT_NAV_TABS,
} from "@/server/modules/settings/contracts";
import { MusicPlayerProvider } from "./_components/MusicPlayerContext";
import { SiteFooter } from "./_components/SiteFooter";
import { SiteHeader } from "./_components/SiteHeader";
import "./site.css";

function loadSiteInfo() {
  try {
    return getSettingsService().getPublic();
  } catch {
    return {
      title: "Folio",
      tabTitle: "Folio",
      favicon: "",
      subtitle: "A minimal, fast personal blog and digital garden.",
      author: "Owner",
      language: "zh-CN",
      navTabs: DEFAULT_NAV_TABS,
      hero: DEFAULT_HOME_HERO,
      extra: {},
    };
  }
}

function loadExternalLinks(): PublicExternalLinksView {
  try {
    return getExternalLinksService().getPublicMenu();
  } catch {
    return {
      config: DEFAULT_EXTERNAL_LINKS_MENU_CONFIG,
      items: [],
    };
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const settings = loadSiteInfo();
  const siteUrl = getPublicSiteUrl();
  return {
    description: settings.subtitle,
    alternates: {
      types: {
        "application/rss+xml": `${siteUrl}/rss.xml`,
      },
    },
  };
}

export default function SiteLayout({ children }: { children: ReactNode }) {
  const settings = loadSiteInfo();
  const externalLinks = loadExternalLinks();

  return (
    <div className="site-root">
      <MusicPlayerProvider>
        <SiteHeader
          title={settings.title}
          navTabs={settings.navTabs}
          externalLinks={externalLinks}
          heroEnabled={settings.hero.enabled}
          signatureStyle={settings.hero.signature.style}
        />
        <main className="site-main">
          <div className="site-container">{children}</div>
        </main>
        <SiteFooter
          title={settings.title}
          author={settings.author}
          navTabs={settings.navTabs}
        />
      </MusicPlayerProvider>
    </div>
  );
}
