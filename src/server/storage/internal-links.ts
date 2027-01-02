/**
 * Pure helper (no `server-only`, no `@/` alias) shared between the Markdown
 * renderer and CLI maintenance scripts (`scripts/db-reconcile.ts`).
 *
 * Extracts referenced internal post/note slugs from both wiki links `[[slug]]`
 * and internal Markdown links `/posts/<slug>` or `/notes/<slug>`, ignoring
 * code blocks and external origins.
 */
export interface ExtractInternalLinksOptions {
  siteUrl?: string;
}

function parseOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function extractInternalSlugFromHref(
  rawHref: string,
  allowedOrigin: string | null,
  slugPattern: RegExp,
): string | null {
  let href = rawHref.trim();
  if (!href) return null;
  // Strip optional surrounding angle brackets `<url>` and trailing title `"title"`
  if (href.startsWith("<")) {
    const closeIdx = href.indexOf(">");
    if (closeIdx > 1) {
      href = href.slice(1, closeIdx).trim();
    }
  } else {
    const spaceIdx = href.search(/\s/);
    if (spaceIdx > 0) {
      href = href.slice(0, spaceIdx);
    }
  }

  let pathname: string;
  if (href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/\\")) {
    pathname = href.split(/[?#]/, 1)[0] ?? "";
  } else if (/^https?:\/\//i.test(href)) {
    if (!allowedOrigin) return null;
    try {
      const parsed = new URL(href);
      if (parsed.origin.toLowerCase() !== allowedOrigin) {
        return null;
      }
      pathname = parsed.pathname;
    } catch {
      return null;
    }
  } else {
    return null;
  }

  const match = /^\/(?:posts|notes)\/([a-z0-9][a-z0-9-]*)(?:\/)?$/i.exec(
    pathname,
  );
  if (!match?.[1]) return null;
  const candidate = match[1].trim().toLowerCase();
  return slugPattern.test(candidate) ? candidate : null;
}

export function extractInternalLinks(
  markdown: string,
  options?: ExtractInternalLinksOptions,
): string[] {
  if (!markdown) return [];
  const slugs = new Set<string>();
  const slugPattern = /^[a-z0-9][a-z0-9-]*$/;
  const allowedOrigin = parseOrigin(
    options?.siteUrl ?? process.env.SITE_URL ?? process.env.FRONTEND_ORIGIN,
  );
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);

  for (let i = 0; i < segments.length; i += 2) {
    const text = segments[i] ?? "";

    const wikiRegex = /\[\[([^\]|]+?)(?:\|[^\]]+?)?]]/g;
    let match: RegExpExecArray | null;
    while ((match = wikiRegex.exec(text)) !== null) {
      const candidate = match[1]?.trim().toLowerCase() ?? "";
      if (slugPattern.test(candidate)) slugs.add(candidate);
    }

    const mdLinkRegex = /]\(\s*([^)\n]+?)\s*\)/g;
    while ((match = mdLinkRegex.exec(text)) !== null) {
      const candidate = extractInternalSlugFromHref(
        match[1] ?? "",
        allowedOrigin,
        slugPattern,
      );
      if (candidate) slugs.add(candidate);
    }
  }

  return [...slugs];
}
