import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getPublicSiteUrl } from "@/server/env";
import { getSettingsService } from "@/server/modules/settings";
import { SiteFooter } from "./_components/SiteFooter";
import { SiteHeader } from "./_components/SiteHeader";
import "./site.css";

function loadSiteInfo() {
  try {
    return getSettingsService().getPublic();
  } catch {
    return {
      title: "Folio",
      subtitle: "A minimal, fast personal blog and digital garden.",
      author: "Owner",
      language: "zh-CN",
      extra: {},
    };
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const settings = loadSiteInfo();
  const siteUrl = getPublicSiteUrl();
  return {
    title: {
      default: settings.title,
      template: `%s · ${settings.title}`,
    },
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

  return (
    <div className="site-root">
      <SiteHeader title={settings.title} />
      <main className="site-main">
        <div className="site-container">{children}</div>
      </main>
      <SiteFooter title={settings.title} author={settings.author} />
    </div>
  );
}
