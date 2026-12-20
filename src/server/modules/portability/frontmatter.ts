import type { PostKind, PostMaturity, PostStatus } from "@/server/db/schema";

export interface MarkdownFrontmatter {
  title?: string;
  slug?: string;
  kind?: PostKind;
  status?: PostStatus;
  maturity?: PostMaturity | null;
  summary?: string;
  category?: string;
  tags?: string[];
  cover?: string;
  isPinned?: boolean;
  publishedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

function escapeYamlString(value: string): string {
  if (
    value === "" ||
    /[:#\n\r\t"'[\]{},&*?|>!%@`-]/.test(value) ||
    /^\s|\s$/.test(value)
  ) {
    return JSON.stringify(value);
  }
  return value;
}

export function serializeMarkdownWithFrontmatter(
  meta: MarkdownFrontmatter,
  content: string,
): string {
  const lines: string[] = ["---"];
  if (meta.title !== undefined) {
    lines.push(`title: ${escapeYamlString(meta.title)}`);
  }
  if (meta.slug !== undefined) {
    lines.push(`slug: ${escapeYamlString(meta.slug)}`);
  }
  if (meta.kind !== undefined) {
    lines.push(`kind: ${meta.kind}`);
  }
  if (meta.status !== undefined) {
    lines.push(`status: ${meta.status}`);
  }
  if (meta.maturity) {
    lines.push(`maturity: ${meta.maturity}`);
  }
  if (meta.summary) {
    lines.push(`summary: ${escapeYamlString(meta.summary)}`);
  }
  if (meta.category) {
    lines.push(`category: ${escapeYamlString(meta.category)}`);
  }
  if (meta.tags && meta.tags.length > 0) {
    lines.push("tags:");
    for (const tag of meta.tags) {
      lines.push(`  - ${escapeYamlString(tag)}`);
    }
  }
  if (meta.cover) {
    lines.push(`cover: ${escapeYamlString(meta.cover)}`);
  }
  if (meta.isPinned) {
    lines.push("isPinned: true");
  }
  if (meta.publishedAt) {
    lines.push(`publishedAt: ${escapeYamlString(meta.publishedAt)}`);
  }
  if (meta.createdAt) {
    lines.push(`createdAt: ${escapeYamlString(meta.createdAt)}`);
  }
  if (meta.updatedAt) {
    lines.push(`updatedAt: ${escapeYamlString(meta.updatedAt)}`);
  }
  lines.push("---", "");
  return `${lines.join("\n")}${content.replace(/\r\n/g, "\n")}\n`;
}

function unquoteYamlScalar(raw: string): string {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      return String(JSON.parse(s));
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

export function parseMarkdownWithFrontmatter(raw: string): {
  meta: MarkdownFrontmatter;
  body: string;
} {
  const normalized = raw.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
  if (!match) {
    return { meta: {}, body: normalized.trim() };
  }

  const header = match[1] ?? "";
  const body = (match[2] ?? "").trim();
  const meta: MarkdownFrontmatter = {};
  const lines = header.split("\n");
  let activeArrayKey: "tags" | null = null;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;

    if (activeArrayKey && /^\s+-\s+(.+)$/.test(line)) {
      const item = unquoteYamlScalar(line.replace(/^\s+-\s+/, ""));
      if (item) {
        meta.tags = [...(meta.tags ?? []), item];
      }
      continue;
    }

    const kv = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) {
      activeArrayKey = null;
      continue;
    }
    const key = kv[1]!.toLowerCase();
    const rawVal = (kv[2] ?? "").trim();
    activeArrayKey = null;

    if (key === "tags") {
      if (!rawVal) {
        activeArrayKey = "tags";
        meta.tags = meta.tags ?? [];
      } else if (rawVal.startsWith("[") && rawVal.endsWith("]")) {
        meta.tags = rawVal
          .slice(1, -1)
          .split(",")
          .map((item) => unquoteYamlScalar(item))
          .filter(Boolean);
      } else {
        meta.tags = rawVal
          .split(/[,，]/)
          .map((item) => unquoteYamlScalar(item))
          .filter(Boolean);
      }
      continue;
    }

    const val = unquoteYamlScalar(rawVal);
    switch (key) {
      case "title":
        meta.title = val;
        break;
      case "slug":
        meta.slug = val;
        break;
      case "kind":
        if (val === "post" || val === "note" || val === "page") {
          meta.kind = val;
        }
        break;
      case "status":
        if (
          val === "draft" ||
          val === "scheduled" ||
          val === "published" ||
          val === "archived"
        ) {
          meta.status = val;
        }
        break;
      case "maturity":
        if (val === "seedling" || val === "budding" || val === "evergreen") {
          meta.maturity = val;
        }
        break;
      case "summary":
      case "description":
        meta.summary = val;
        break;
      case "category":
        meta.category = val;
        break;
      case "cover":
        meta.cover = val;
        break;
      case "ispinned":
      case "pinned":
        meta.isPinned = val === "true" || val === "1";
        break;
      case "publishedat":
      case "date":
        if (val && !Number.isNaN(Date.parse(val))) {
          meta.publishedAt = new Date(val).toISOString();
        }
        break;
      default:
        break;
    }
  }

  return { meta, body };
}
