/**
 * Shared client/server helpers for identifying and constructing Folio's
 * server-protected blurred media endpoints.
 *
 * Blurred images are rendered on public pages as `/api/media/file/<id>?variant=blur`
 * (never exposing the raw `/m/<remotePath>` or upstream imagebed URL to guests).
 * Once signed in and manually clicked, the client requests `/api/media/file/<id>`.
 */

export interface ParsedBlurredMediaUrl {
  mediaId: number;
  blurUrl: string;
  fullUrl: string;
}

export function buildBlurredMediaPreviewUrl(mediaId: number): string {
  return `/api/media/file/${mediaId}?variant=blur`;
}

export function buildProtectedMediaOriginalUrl(mediaId: number): string {
  return `/api/media/file/${mediaId}`;
}

export function parseBlurredMediaUrl(
  rawUrl?: string | null,
): ParsedBlurredMediaUrl | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed, "https://folio.local");
    const match = /^\/api\/media\/file\/(\d+)$/.exec(parsed.pathname);
    if (!match) return null;
    if (parsed.searchParams.get("variant") !== "blur") return null;

    const mediaId = Number(match[1]);
    if (!Number.isInteger(mediaId) || mediaId <= 0) return null;

    return {
      mediaId,
      blurUrl: buildBlurredMediaPreviewUrl(mediaId),
      fullUrl: buildProtectedMediaOriginalUrl(mediaId),
    };
  } catch {
    return null;
  }
}

export function isBlurredMediaUrl(rawUrl?: string | null): boolean {
  return parseBlurredMediaUrl(rawUrl) !== null;
}
