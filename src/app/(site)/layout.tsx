import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getExternalLinksService } from "@/server/modules/external-links";
import {
  DEFAULT_EXTERNAL_LINKS_MENU_CONFIG,
  type PublicExternalLinksView,
} from "@/server/modules/external-links/contracts";
import { getReactionsService } from "@/server/modules/reactions";
import {
  buildSiteLayoutMetadata,
  loadSafePublicSettings,
} from "@/server/modules/settings";
import { EditorialFontLoader } from "./_components/EditorialFontLoader";
import { MusicPlayerProvider } from "./_components/MusicPlayerContext";
import { SiteFooter } from "./_components/SiteFooter";
import { SiteHeader } from "./_components/SiteHeader";
import { VisitorAuthProvider } from "./_components/VisitorAuthContext";
import "./site.css";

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

function loadSiteStats(): { totalViews: number; totalVisitors: number } {
  try {
    const stats = getReactionsService().getSiteViewStats();
    return {
      totalViews: stats.totalViews,
      totalVisitors: stats.totalVisitors,
    };
  } catch {
    return { totalViews: 0, totalVisitors: 0 };
  }
}

export async function generateMetadata(): Promise<Metadata> {
  return buildSiteLayoutMetadata();
}

export default function SiteLayout({ children }: { children: ReactNode }) {
  const settings = loadSafePublicSettings();
  const externalLinks = loadExternalLinks();
  const initialStats = loadSiteStats();

  const currentYear = new Date().getFullYear();

  return (
    <div className="site-root">
      <EditorialFontLoader />
      <div className="site-margin-folio" aria-hidden="true">
        <span>FOLIO</span>
        <span className="site-margin-folio-sep" />
        <span>{settings.title.toUpperCase()}</span>
        <span className="site-margin-folio-sep" />
        <span>VOL. {currentYear}</span>
      </div>
      <VisitorAuthProvider>
        <MusicPlayerProvider>
          <SiteHeader
            title={settings.title}
            navTabs={settings.navTabs}
            externalLinks={externalLinks}
            heroEnabled={settings.hero.enabled}
            signature={settings.hero.signature}
          />
          <main className="site-main">
            <div className="site-container">{children}</div>
          </main>
          <SiteFooter
            title={settings.title}
            author={settings.author}
            navTabs={settings.navTabs}
            initialTotalViews={initialStats.totalViews}
            initialTotalVisitors={initialStats.totalVisitors}
          />
        </MusicPlayerProvider>
      </VisitorAuthProvider>
    </div>
  );
}
