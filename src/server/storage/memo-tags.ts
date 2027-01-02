/**
 * Pure helper (no `server-only`, no `@/` alias) shared between the Memos
 * service and CLI maintenance scripts (`scripts/db-reconcile.ts`).
 */

const INLINE_TAG_REGEX = /(?:^|\s)#([\p{L}\p{N}_-]{1,24})/gu;

export function parseManualMemoTags(rawTags: string): string[] {
  if (!rawTags) return [];
  const items = rawTags
    .split(/[,，、;；\s]+/)
    .map((s) => s.replace(/^#+/, "").trim())
    .filter(Boolean);
  return [...new Set(items)].slice(0, 10);
}

export function extractInlineMemoTags(content: string): string[] {
  if (!content) return [];
  const items = [...content.matchAll(INLINE_TAG_REGEX)].map((m) =>
    m[1]!.trim(),
  );
  return [...new Set(items.filter(Boolean))].slice(0, 10);
}

export function parseMemoTags(rawTags: string, content: string): string[] {
  const fromField = parseManualMemoTags(rawTags);
  const inlineMatches = extractInlineMemoTags(content);
  return [...new Set([...fromField, ...inlineMatches])].slice(0, 10);
}
