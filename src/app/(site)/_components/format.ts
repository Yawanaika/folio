export function formatEditorialDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}.${m}.${day}`;
}

export function formatMonthDay(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${m}.${day}`;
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
