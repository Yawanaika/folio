/**
 * Top-level route segments reserved by Folio's built-in pages, feeds, and
 * system endpoints. Standalone pages (`kind = "page"`) mount at `/<slug>`,
 * so these slugs must not be claimed (except `about`, which `src/app/(site)/about/page.tsx`
 * intentionally supports as a customizable standalone page override).
 */
export const RESERVED_STANDALONE_PAGE_SLUGS: ReadonlySet<string> = new Set([
  "admin",
  "api",
  "anime",
  "archive",
  "bookmarks",
  "books",
  "categories",
  "friends",
  "games",
  "go",
  "graph",
  "guestbook",
  "m",
  "memos",
  "music",
  "notes",
  "now",
  "photos",
  "posts",
  "projects",
  "search",
  "series",
  "tags",
]);

const RESERVED_AUTO_REDIRECT_PREFIXES = [
  "/admin",
  "/api",
  "/_next",
  "/m/",
  "/go/",
];

const RESERVED_AUTO_REDIRECT_EXACT_PATHS: ReadonlySet<string> = new Set([
  "/",
  "/about",
  "/m",
  "/go",
  ...Array.from(RESERVED_STANDALONE_PAGE_SLUGS, (slug) => `/${slug}`),
]);

export function isReservedStandalonePageSlug(slug: string): boolean {
  return RESERVED_STANDALONE_PAGE_SLUGS.has(slug.trim().toLowerCase());
}

export function isReservedAutoRedirectSourcePath(sourcePath: string): boolean {
  const normalized = sourcePath.trim().toLowerCase();
  if (!normalized) return true;
  if (RESERVED_AUTO_REDIRECT_EXACT_PATHS.has(normalized)) return true;
  return RESERVED_AUTO_REDIRECT_PREFIXES.some(
    (prefix) =>
      normalized === prefix ||
      normalized.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`),
  );
}
