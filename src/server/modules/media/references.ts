import "server-only";
import type { AppDatabase } from "@/server/db/client";
import {
  album,
  animeItem,
  friendLink,
  media,
  memo,
  photo,
  post,
  project,
  siteSetting,
} from "@/server/db/schema";

export type MediaReferenceSource =
  | "post"
  | "memo"
  | "album"
  | "photo"
  | "project"
  | "friend"
  | "anime"
  | "setting";

export interface MediaReferenceDto {
  source: MediaReferenceSource;
  id: string | number;
  label: string;
}

interface ScannedCorpusEntry {
  source: MediaReferenceSource;
  id: string | number;
  label: string;
  haystack: string;
}

function buildSearchNeedles(row: Pick<typeof media.$inferSelect, "id" | "remotePath" | "url">): string[] {
  const needles = new Set<string>();
  const cleanRemote = row.remotePath.trim().replace(/^\/+/, "");
  if (cleanRemote) {
    needles.add(cleanRemote);
    needles.add(`/m/${cleanRemote}`);
  }
  const cleanUrl = row.url.trim();
  if (cleanUrl) {
    needles.add(cleanUrl);
  }
  needles.add(`/api/media/file/${row.id}`);
  return [...needles].filter((n) => n.length >= 4);
}

function collectCorpus(db: AppDatabase): ScannedCorpusEntry[] {
  const corpus: ScannedCorpusEntry[] = [];

  for (const row of db
    .select({
      id: post.id,
      title: post.title,
      kind: post.kind,
      cover: post.cover,
      content: post.content,
    })
    .from(post)
    .all()) {
    const haystack = `${row.cover}\n${row.content}`;
    if (haystack.trim()) {
      corpus.push({
        source: "post",
        id: row.id,
        label: `${row.kind === "note" ? "笔记" : row.kind === "page" ? "独立页" : "文章"}《${row.title}》`,
        haystack,
      });
    }
  }

  for (const row of db
    .select({ id: memo.id, content: memo.content, imagesJson: memo.imagesJson })
    .from(memo)
    .all()) {
    const imgs = Array.isArray(row.imagesJson)
      ? row.imagesJson.join("\n")
      : String(row.imagesJson ?? "");
    const haystack = `${row.content}\n${imgs}`;
    if (haystack.trim()) {
      corpus.push({
        source: "memo",
        id: row.id,
        label: `碎碎念 #${row.id}`,
        haystack,
      });
    }
  }

  for (const row of db
    .select({ id: album.id, title: album.title, cover: album.cover })
    .from(album)
    .all()) {
    if (row.cover.trim()) {
      corpus.push({
        source: "album",
        id: row.id,
        label: `相册《${row.title}》封面`,
        haystack: row.cover,
      });
    }
  }

  for (const row of db
    .select({ id: photo.id, title: photo.title, url: photo.url })
    .from(photo)
    .all()) {
    if (row.url.trim()) {
      corpus.push({
        source: "photo",
        id: row.id,
        label: `照片 #${row.id}${row.title ? `（${row.title}）` : ""}`,
        haystack: row.url,
      });
    }
  }

  for (const row of db
    .select({ id: project.id, title: project.title, cover: project.cover })
    .from(project)
    .all()) {
    if (row.cover.trim()) {
      corpus.push({
        source: "project",
        id: row.id,
        label: `项目《${row.title}》封面`,
        haystack: row.cover,
      });
    }
  }

  for (const row of db
    .select({ id: friendLink.id, name: friendLink.name, avatar: friendLink.avatar })
    .from(friendLink)
    .all()) {
    if (row.avatar.trim()) {
      corpus.push({
        source: "friend",
        id: row.id,
        label: `友链《${row.name}》头像`,
        haystack: row.avatar,
      });
    }
  }

  for (const row of db
    .select({
      subjectId: animeItem.subjectId,
      name: animeItem.name,
      nameCn: animeItem.nameCn,
      coverLarge: animeItem.coverLarge,
      customCoverUrl: animeItem.customCoverUrl,
    })
    .from(animeItem)
    .all()) {
    const haystack = `${row.customCoverUrl}\n${row.coverLarge}`;
    if (haystack.trim()) {
      corpus.push({
        source: "anime",
        id: row.subjectId,
        label: `动漫《${row.nameCn || row.name}》封面`,
        haystack,
      });
    }
  }

  for (const row of db.select().from(siteSetting).all()) {
    if (row.key.startsWith("private.")) continue;
    const rawText =
      typeof row.valueJson === "string"
        ? row.valueJson
        : JSON.stringify(row.valueJson ?? "");
    if (rawText.trim()) {
      corpus.push({
        source: "setting",
        id: row.key,
        label: `站点设置 (${row.key})`,
        haystack: rawText,
      });
    }
  }

  return corpus;
}

export function scanMediaReferences(
  db: AppDatabase,
  rows: Array<Pick<typeof media.$inferSelect, "id" | "remotePath" | "url">>,
): Map<number, MediaReferenceDto[]> {
  const result = new Map<number, MediaReferenceDto[]>();
  if (rows.length === 0) return result;

  const corpus = collectCorpus(db);

  for (const row of rows) {
    const needles = buildSearchNeedles(row);
    const refs: MediaReferenceDto[] = [];
    for (const entry of corpus) {
      if (needles.some((needle) => entry.haystack.includes(needle))) {
        refs.push({
          source: entry.source,
          id: entry.id,
          label: entry.label,
        });
      }
    }
    result.set(row.id, refs);
  }

  return result;
}
