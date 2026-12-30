import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getPublicSiteUrl } from "@/server/env";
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
import { JsonLd } from "./_components/JsonLd";
import { MusicPlayerProvider } from "./_components/MusicPlayerContext";
import { SiteFooter } from "./_components/SiteFooter";
import { SiteHeader } from "./_components/SiteHeader";
import { StudyAmbienceProvider } from "./_components/StudyAmbienceContext";
import { StudyAmbienceLayer } from "./_components/StudyAmbienceLayer";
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

  const currentYear = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    timeZone: "Asia/Shanghai",
  }).format(new Date());
  const siteUrl = getPublicSiteUrl();
  const sameAs = settings.hero.socials
    .filter((s) => s.enabled && /^https?:\/\//i.test(s.url))
    .map((s) => s.url);

  const siteJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        name: settings.title,
        url: siteUrl,
        description: settings.subtitle,
        inLanguage: settings.language || "zh-CN",
        potentialAction: {
          "@type": "SearchAction",
          target: `${siteUrl}/search?q={search_term_string}`,
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "Person",
        name: settings.author || settings.title,
        url: siteUrl,
        ...(settings.hero.bio ? { description: settings.hero.bio } : {}),
        ...(sameAs.length > 0 ? { sameAs } : {}),
      },
    ],
  };

  return (
    <div className="site-root">
      <a href="#main-content" className="skip-to-content">
        跳至正文
      </a>
      <JsonLd data={siteJsonLd} />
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
          <StudyAmbienceProvider>
            <StudyAmbienceLayer
              siteTitle={settings.title}
              signatureStyle={settings.hero.signature.style}
            />
            <SiteHeader
              title={settings.title}
              navTabs={settings.navTabs}
              externalLinks={externalLinks}
              heroEnabled={settings.hero.enabled}
              signature={settings.hero.signature}
            />
            <main id="main-content" className="site-main" tabIndex={-1}>
              <div className="site-container">{children}</div>
            </main>
            <SiteFooter
              title={settings.title}
              author={settings.author}
              navTabs={settings.navTabs}
              initialTotalViews={initialStats.totalViews}
              initialTotalVisitors={initialStats.totalVisitors}
            />
          </StudyAmbienceProvider>
        </MusicPlayerProvider>
      </VisitorAuthProvider>
    </div>
  );
}
