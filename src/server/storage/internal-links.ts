/**
 * Pure helper (no `server-only`, no `@/` alias) shared between the Markdown
 * renderer and CLI maintenance scripts (`scripts/db-reconcile.ts`).
 *
 * Extracts referenced internal post/note slugs from both wiki links `[[slug]]`
 * and Markdown links `/posts/<slug>` or `/notes/<slug>`, ignoring code blocks.
 */
export function extractInternalLinks(markdown: string): string[] {
  if (!markdown) return [];
  const slugs = new Set<string>();
  const slugPattern = /^[a-z0-9][a-z0-9-]*$/;
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);

  for (let i = 0; i < segments.length; i += 2) {
    const text = segments[i] ?? "";

    const wikiRegex = /\[\[([^\]|]+?)(?:\|[^\]]+?)?]]/g;
    let match: RegExpExecArray | null;
    while ((match = wikiRegex.exec(text)) !== null) {
      const candidate = match[1]?.trim().toLowerCase() ?? "";
      if (slugPattern.test(candidate)) slugs.add(candidate);
    }

    const mdLinkRegex =
      /]\(\s*(?:https?:\/\/[^/\s)]+)?\/(?:posts|notes)\/([a-z0-9][a-z0-9-]*)(?:[/?#][^)]*)?\s*\)/gi;
    while ((match = mdLinkRegex.exec(text)) !== null) {
      const candidate = match[1]?.trim().toLowerCase() ?? "";
      if (slugPattern.test(candidate)) slugs.add(candidate);
    }
  }

  return [...slugs];
}
