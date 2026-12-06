import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getSettingsService } from "@/server/modules/settings";

export async function generateMetadata(): Promise<Metadata> {
  try {
    const settings = getSettingsService().getPublic();
    return {
      title: {
        default: settings.tabTitle,
        template: `%s · ${settings.tabTitle}`,
      },
      description: settings.subtitle,
      ...(settings.favicon
        ? {
            icons: {
              icon: settings.favicon,
              shortcut: settings.favicon,
              apple: settings.favicon,
            },
          }
        : {}),
    };
  } catch {
    return {
      title: "Folio",
      description: "A minimal, fast personal blog and digital garden.",
    };
  }
}

const THEME_INIT_SCRIPT = `(function(){try{var k="folio-theme";var s=localStorage.getItem(k);var t=s==="dark"||s==="light"?s:(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t;}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
          <title></title>
      </head>
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
