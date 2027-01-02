/**
 * Normalizes a Next.js dynamic `[slug]` route parameter at most once so
 * `generateMetadata` and Page components resolve the exact same slug even
 * when one receives a percent-encoded value (`%E4%B8%AD%E6%96%87`) and the
 * other receives an already-decoded string (`中文`).
 *
 * Invalid percent-encoding sequences return the trimmed raw string safely.
 */
export function normalizeRouteSlugParam(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.includes("%")) return trimmed;
  try {
    return decodeURIComponent(trimmed).trim();
  } catch {
    return trimmed;
  }
}
