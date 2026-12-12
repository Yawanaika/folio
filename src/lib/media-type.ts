export const IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;

export const VIDEO_MIME_TYPES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/ogg",
] as const;

export const IMAGE_ACCEPT_ATTR = IMAGE_MIME_TYPES.join(",");
export const VIDEO_ACCEPT_ATTR = VIDEO_MIME_TYPES.join(",");
export const MEDIA_ACCEPT_ATTR = [
  ...IMAGE_MIME_TYPES,
  ...VIDEO_MIME_TYPES,
].join(",");

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "ogv", "ogg"]);

export function isVideoMime(mime?: string | null): boolean {
  return Boolean(mime && mime.trim().toLowerCase().startsWith("video/"));
}

export function isVideoUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  try {
    const parsed = new URL(trimmed, "https://folio.local");
    const hash = parsed.hash.toLowerCase();
    if (hash === "#video" || hash.startsWith("#video&")) return true;
    const mediaHint = parsed.searchParams.get("media")?.toLowerCase();
    if (mediaHint === "video" || parsed.searchParams.get("video") === "1") {
      return true;
    }
    const pathname = parsed.pathname.toLowerCase();
    const lastDot = pathname.lastIndexOf(".");
    if (lastDot < 0) return false;
    const ext = pathname.slice(lastDot + 1);
    return VIDEO_EXTENSIONS.has(ext);
  } catch {
    return /\.(?:mp4|webm|mov|m4v|ogv|ogg)(?:[?#].*)?$/i.test(trimmed);
  }
}

export function isVideoMedia(input: {
  mime?: string | null;
  url?: string | null;
}): boolean {
  return isVideoMime(input.mime) || isVideoUrl(input.url);
}

/**
 * Strips the internal `#video` hint hash before setting `<video src>` so the
 * browser requests the clean media URL.
 */
export function stripVideoHintHash(rawUrl: string): string {
  return rawUrl.replace(/#video(?:&.*)?$/i, "");
}

export function buildMediaMarkdown(
  url: string,
  alt = "",
  mime?: string | null,
): string {
  const cleanAlt = alt.replace(/[\r\n[\]]/g, " ").trim();
  const needsHint = isVideoMime(mime) && !isVideoUrl(url);
  const targetUrl = needsHint ? `${url}#video` : url;
  return `![${cleanAlt}](${targetUrl})`;
}
