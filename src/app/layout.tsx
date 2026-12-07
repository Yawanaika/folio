import type { Metadata } from "next";
import type { ReactNode } from "react";
import { buildRootMetadata } from "@/server/modules/settings";

export async function generateMetadata(): Promise<Metadata> {
  return buildRootMetadata();
}

const THEME_INIT_SCRIPT = `(function(){try{var k="folio-theme";var s=localStorage.getItem(k);var t=s==="dark"||s==="light"?s:(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t;}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
