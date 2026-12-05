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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
