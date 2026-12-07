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
import { MusicPlayerProvider } from "./_components/MusicPlayerContext";
import { SiteFooter } from "./_components/SiteFooter";
import { SiteHeader } from "./_components/SiteHeader";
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

function loadSiteTotalViews(): number {
  try {
    return getReactionsService().getSiteViewStats().totalViews;
  } catch {
    return 0;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  return buildSiteLayoutMetadata();
}

export default function SiteLayout({ children }: { children: ReactNode }) {
  const settings = loadSafePublicSettings();
  const externalLinks = loadExternalLinks();
  const initialTotalViews = loadSiteTotalViews();

  return (
    <div className="site-root">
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
          initialTotalViews={initialTotalViews}
        />
      </MusicPlayerProvider>
    </div>
  );
}
