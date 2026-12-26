import "server-only";

export interface ParsedFeedEntry {
  guid: string;
  title: string;
  url: string;
  summary: string;
  publishedAt: Date;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : "";
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function stripTags(raw: string): string {
  return decodeXmlEntities(raw)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const re = new RegExp(
    `<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`,
    "i",
  );
  const m = re.exec(block);
  return m?.[1] ? m[1].trim() : "";
}

function normalizeHttpUrl(raw: string, baseUrl: string): string | null {
  const clean = decodeXmlEntities(raw).trim();
  if (!clean) return null;
  try {
    const resolved = new URL(clean, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return null;
    }
    return resolved.toString().slice(0, 2048);
  } catch {
    return null;
  }
}

function parseFeedDate(raw: string, fallback: Date): Date {
  const clean = stripTags(raw);
  if (!clean) return fallback;
  const ts = Date.parse(clean);
  if (Number.isNaN(ts)) return fallback;
  // Guard against wildly future dates (cap to +1 day)
  const maxMs = Date.now() + 24 * 60 * 60 * 1000;
  return new Date(Math.min(ts, maxMs));
}

/**
 * Parses RSS 2.0, Atom 1.0, or JSON Feed 1.1 payloads into normalized entries.
 */
export function parseFriendFeed(
  body: string,
  baseUrl: string,
  maxItems = 5,
): ParsedFeedEntry[] {
  const trimmed = body.trim();
  if (!trimmed) return [];
  const now = new Date();

  // JSON Feed 1.1 support
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        items?: Array<{
          id?: unknown;
          url?: unknown;
          title?: unknown;
          summary?: unknown;
          content_text?: unknown;
          content_html?: unknown;
          date_published?: unknown;
          date_modified?: unknown;
        }>;
      };
      const out: ParsedFeedEntry[] = [];
      for (const item of parsed.items ?? []) {
        if (!item || typeof item !== "object") continue;
        const url =
          typeof item.url === "string"
            ? normalizeHttpUrl(item.url, baseUrl)
            : null;
        if (!url) continue;
        const title =
          typeof item.title === "string" ? stripTags(item.title).slice(0, 180) : "";
        if (!title) continue;
        const summarySrc =
          typeof item.summary === "string" && item.summary.trim()
            ? item.summary
            : typeof item.content_text === "string" && item.content_text.trim()
              ? item.content_text
              : typeof item.content_html === "string"
                ? item.content_html
                : "";
        const guid =
          typeof item.id === "string" && item.id.trim()
            ? item.id.trim().slice(0, 300)
            : url;
        const rawDate =
          typeof item.date_published === "string"
            ? item.date_published
            : typeof item.date_modified === "string"
              ? item.date_modified
              : "";
        out.push({
          guid,
          title,
          url,
          summary: stripTags(summarySrc).slice(0, 220),
          publishedAt: parseFeedDate(rawDate, now),
        });
        if (out.length >= maxItems) break;
      }
      return out;
    } catch {
      return [];
    }
  }

  const out: ParsedFeedEntry[] = [];
  const rssItems = trimmed.match(/<item\b[\s\S]*?<\/item>/gi);
  if (rssItems && rssItems.length > 0) {
    for (const block of rssItems) {
      const rawLink = extractTag(block, "link");
      const url = normalizeHttpUrl(rawLink, baseUrl);
      if (!url) continue;
      const title = stripTags(extractTag(block, "title")).slice(0, 180);
      if (!title) continue;
      const rawGuid = stripTags(extractTag(block, "guid"));
      const rawDesc =
        extractTag(block, "description") ||
        extractTag(block, "content:encoded");
      const rawDate =
        extractTag(block, "pubDate") ||
        extractTag(block, "dc:date") ||
        extractTag(block, "published");
      out.push({
        guid: (rawGuid || url).slice(0, 300),
        title,
        url,
        summary: stripTags(rawDesc).slice(0, 220),
        publishedAt: parseFeedDate(rawDate, now),
      });
      if (out.length >= maxItems) break;
    }
    return out;
  }

  // Atom 1.0 `<entry>`
  const atomEntries = trimmed.match(/<entry\b[\s\S]*?<\/entry>/gi);
  if (atomEntries && atomEntries.length > 0) {
    for (const block of atomEntries) {
      const altLinkMatch =
        /<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(
          block,
        ) ||
        /<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(block);
      const url = altLinkMatch?.[1]
        ? normalizeHttpUrl(altLinkMatch[1], baseUrl)
        : null;
      if (!url) continue;
      const title = stripTags(extractTag(block, "title")).slice(0, 180);
      if (!title) continue;
      const rawId = stripTags(extractTag(block, "id"));
      const rawSummary =
        extractTag(block, "summary") || extractTag(block, "content");
      const rawDate =
        extractTag(block, "published") || extractTag(block, "updated");
      out.push({
        guid: (rawId || url).slice(0, 300),
        title,
        url,
        summary: stripTags(rawSummary).slice(0, 220),
        publishedAt: parseFeedDate(rawDate, now),
      });
      if (out.length >= maxItems) break;
    }
  }

  return out;
}
