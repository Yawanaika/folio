"use client";

/**
 * Editorial serif typography relies on local/system CJK & Latin serif font
 * stacks defined in `site.css`, avoiding third-party requests to Google Fonts
 * (better mainland China latency and zero external font tracking).
 */
export function EditorialFontLoader() {
  return null;
}
