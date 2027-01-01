import fs from "node:fs";
import path from "node:path";
import { openDatabase } from "../src/server/db/open";
import {
  extractExternalUrlsFromMarkdown,
  probeExternalLink,
} from "../src/server/storage/link-probe";

const dbPath = path.resolve(process.env.DATABASE_PATH || "./data/folio.db");
const rawReadOnly = (process.env.SITE_READ_ONLY ?? "").trim().toLowerCase();
const isReadOnly = rawReadOnly === "1" || rawReadOnly === "true";

function parseCliScope(argv: string[]): "all" | "bookmarks" | "posts" {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg.startsWith("--scope=")) {
      const val = arg.slice("--scope=".length).trim().toLowerCase();
      if (val === "bookmarks" || val === "posts" || val === "all") return val;
    } else if (arg === "--scope" && argv[i + 1]) {
      const val = argv[i + 1]!.trim().toLowerCase();
      if (val === "bookmarks" || val === "posts" || val === "all") return val;
    }
  }
  return "all";
}

async function main() {
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database not found: ${dbPath}`);
  }
  const scope = parseCliScope(process.argv.slice(2));
  const sqlite = openDatabase(dbPath, {
    readonly: isReadOnly,
    fileMustExist: true,
  });
  try {
    const sources = new Map<
      string,
      Array<{ type: "bookmark" | "post"; id: number; label: string }>
    >();

    const register = (
      url: string,
      ref: { type: "bookmark" | "post"; id: number; label: string },
    ) => {
      const list = sources.get(url) ?? [];
      if (!list.some((s) => s.type === ref.type && s.id === ref.id)) {
        list.push(ref);
      }
      sources.set(url, list);
    };

    if (scope === "all" || scope === "bookmarks") {
      const bookmarkRows = sqlite
        .prepare(`SELECT id, title, url FROM bookmark`)
        .all() as Array<{ id: number; title: string; url: string }>;
      for (const b of bookmarkRows) {
        register(b.url.trim(), {
          type: "bookmark",
          id: b.id,
          label: `书签：${b.title || b.url}`,
        });
      }
    }

    if (scope === "all" || scope === "posts") {
      const postRows = sqlite
        .prepare(
          `SELECT id, title, kind, content FROM post WHERE status = 'published'`,
        )
        .all() as Array<{
        id: number;
        title: string;
        kind: string;
        content: string;
      }>;
      for (const p of postRows) {
        for (const u of extractExternalUrlsFromMarkdown(p.content)) {
          register(u, {
            type: "post",
            id: p.id,
            label: `${p.kind === "note" ? "笔记" : "文章"}《${p.title}》`,
          });
        }
      }
    }

    const urls = [...sources.keys()].slice(0, 300);
    const broken: Array<{
      url: string;
      statusCode: number | null;
      error: string;
      sources: Array<{ type: "bookmark" | "post"; id: number; label: string }>;
    }> = [];
    let okCount = 0;
    let cursor = 0;

    const worker = async () => {
      while (cursor < urls.length) {
        const u = urls[cursor]!;
        cursor += 1;
        const res = await probeExternalLink(u);
        if (res.ok) okCount += 1;
        else {
          broken.push({
            url: u,
            statusCode: res.statusCode,
            error: res.error,
            sources: sources.get(u) ?? [],
          });
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(6, Math.max(1, urls.length)) }, () =>
        worker(),
      ),
    );

    const report = {
      checkedAt: new Date().toISOString(),
      scope,
      totalScanned: urls.length,
      okCount,
      brokenCount: broken.length,
      broken,
    };

    if (!isReadOnly) {
      sqlite
        .prepare(
          `INSERT INTO site_setting (key, value_json, updated_at)
           VALUES ('private.deadLinkReport', ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        )
        .run(JSON.stringify(report), Date.now());
    }

    console.log(
      `[links:check] scanned=${report.totalScanned} ok=${report.okCount} broken=${report.brokenCount}`,
    );
    for (const item of broken.slice(0, 30)) {
      console.log(
        `  - ${item.url} (${item.error || item.statusCode}) <- ${item.sources.map((s) => s.label).join(", ")}`,
      );
    }
  } finally {
    sqlite.close();
  }
}

main().catch((err) => {
  console.error("[links:check] failed:", err);
  process.exit(1);
});
