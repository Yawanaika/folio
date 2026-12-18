const SITE_DATE_PARTS_FMT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function getShanghaiDateParts(iso: string | null | undefined): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
} | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = SITE_DATE_PARTS_FMT.formatToParts(d);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour"),
    minute: pick("minute"),
  };
}

export function formatEditorialDate(iso: string | null | undefined): string {
  const p = getShanghaiDateParts(iso);
  if (!p) return "";
  return `${p.year}.${p.month}.${p.day}`;
}

export function formatEditorialDateTime(
  iso: string | null | undefined,
  fallback = "",
): string {
  const p = getShanghaiDateParts(iso);
  if (!p) return fallback;
  return `${p.year}.${p.month}.${p.day} ${p.hour}:${p.minute}`;
}

export function formatMonthDay(iso: string | null | undefined): string {
  const p = getShanghaiDateParts(iso);
  if (!p) return "";
  return `${p.month}.${p.day}`;
}

export function formatIsoDateShort(iso: string | null | undefined): string {
  const p = getShanghaiDateParts(iso);
  if (!p) return "";
  return `${p.year}-${p.month}-${p.day}`;
}

export function formatSyncTime(iso: string | null | undefined): string {
  const p = getShanghaiDateParts(iso);
  if (!p) return "";
  return `${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export function maturityText(maturity: string | null | undefined): string {
  switch (maturity) {
    case "seedling":
      return "萌芽";
    case "budding":
      return "成长";
    case "evergreen":
      return "常青";
    default:
      return "";
  }
}

export function postHref(kind: string, slug: string): string {
  if (kind === "note") return `/notes/${encodeURIComponent(slug)}`;
  if (kind === "page") return `/${encodeURIComponent(slug)}`;
  return `/posts/${encodeURIComponent(slug)}`;
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function isExternalHref(href: string): boolean {
  return href.startsWith("http://") || href.startsWith("https://");
}

export function buildPagedHref(
  basePath: string,
  nextPage: number,
  params?: Record<string, string | undefined>,
): string {
  const q = new URLSearchParams();
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value) q.set(key, value);
    }
  }
  if (nextPage > 1) q.set("page", String(nextPage));
  const qs = q.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}
