"use client";

import { useEffect } from "react";

const EDITORIAL_FONT_ID = "folio-editorial-display-font";
const EDITORIAL_FONT_HREF =
  "https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400..600;1,6..72,400..500&display=swap";

/**
 * Progressively loads an editorial display serif (Newsreader, Latin optical-size variable)
 * without blocking SSR or failing offline/Docker builds.
 */
export function EditorialFontLoader() {
  useEffect(() => {
    if (document.getElementById(EDITORIAL_FONT_ID)) return;

    const preconnect = document.createElement("link");
    preconnect.rel = "preconnect";
    preconnect.href = "https://fonts.googleapis.com";
    document.head.appendChild(preconnect);

    const preconnectStatic = document.createElement("link");
    preconnectStatic.rel = "preconnect";
    preconnectStatic.href = "https://fonts.gstatic.com";
    preconnectStatic.crossOrigin = "anonymous";
    document.head.appendChild(preconnectStatic);

    const link = document.createElement("link");
    link.id = EDITORIAL_FONT_ID;
    link.rel = "stylesheet";
    link.href = EDITORIAL_FONT_HREF;
    document.head.appendChild(link);
  }, []);

  return null;
}
