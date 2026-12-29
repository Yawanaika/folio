import "server-only";
import { notLike } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import {
  album,
  animeItem,
  book,
  bookmark,
  friendLink,
  media,
  memo,
  musicPlaylist,
  musicTrack,
  photo,
  post,
  postDraft,
  project,
  series,
  siteSetting,
  user,
} from "@/server/db/schema";

import { readPublicMediaRewriteConfig } from "@/server/modules/imagebed/public-url";
import { extractImagebedRemotePath } from "./blur";
import type {
  MediaReferenceDto,
  MediaReferenceSource,
} from "./contracts";

export type { MediaReferenceDto, MediaReferenceSource };

interface ScannedCorpusEntry {
  source: MediaReferenceSource;
  id: string | number;
  label: string;
  haystack: string;
}

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function stripUrlTrailing(raw: string): string {
  const noHash = raw.split("#")[0] ?? raw;
  const noQuery = noHash.split("?")[0] ?? noHash;
  return noQuery.replace(/[),.;:!?]+$/, "");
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
    .select({
      postId: postDraft.postId,
      snapshotJson: postDraft.snapshotJson,
    })
    .from(postDraft)
    .all()) {
    const rawText =
      typeof row.snapshotJson === "string"
        ? row.snapshotJson
        : JSON.stringify(row.snapshotJson ?? "");
    if (rawText.trim()) {
      corpus.push({
        source: "draft",
        id: row.postId,
        label: `文章草稿 #${row.postId}`,
        haystack: rawText,
      });
    }
  }

  for (const row of db
    .select({ id: series.id, title: series.title, cover: series.cover })
    .from(series)
    .all()) {
    if (row.cover.trim()) {
      corpus.push({
        source: "series",
        id: row.id,
        label: `专栏《${row.title}》封面`,
        haystack: row.cover,
      });
    }
  }

  for (const row of db
    .select({ id: book.id, title: book.title, cover: book.cover })
    .from(book)
    .all()) {
    if (row.cover.trim()) {
      corpus.push({
        source: "book",
        id: row.id,
        label: `书籍《${row.title}》封面`,
        haystack: row.cover,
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
    .select({
      id: photo.id,
      title: photo.title,
      url: photo.url,
      remotePath: photo.remotePath,
    })
    .from(photo)
    .all()) {
    const haystack = [row.url, row.remotePath]
      .filter((s) => s.trim().length > 0)
      .join("\n");
    if (haystack) {
      corpus.push({
        source: "photo",
        id: row.id,
        label: `照片 #${row.id}${row.title ? `（${row.title}）` : ""}`,
        haystack,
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

  for (const row of db
    .select({ id: bookmark.id, title: bookmark.title, icon: bookmark.icon })
    .from(bookmark)
    .all()) {
    if (row.icon.trim()) {
      corpus.push({
        source: "bookmark",
        id: row.id,
        label: `书签《${row.title}》图标`,
        haystack: row.icon,
      });
    }
  }

  for (const row of db
    .select({
      id: musicPlaylist.id,
      title: musicPlaylist.title,
      cover: musicPlaylist.cover,
    })
    .from(musicPlaylist)
    .all()) {
    if (row.cover.trim()) {
      corpus.push({
        source: "music",
        id: `playlist-${row.id}`,
        label: `歌单《${row.title}》封面`,
        haystack: row.cover,
      });
    }
  }

  for (const row of db
    .select({
      id: musicTrack.id,
      title: musicTrack.title,
      cover: musicTrack.cover,
      audioUrl: musicTrack.audioUrl,
    })
    .from(musicTrack)
    .all()) {
    const haystack = `${row.cover}\n${row.audioUrl}`;
    if (haystack.trim()) {
      corpus.push({
        source: "music",
        id: `track-${row.id}`,
        label: `音乐《${row.title}》资源`,
        haystack,
      });
    }
  }

  for (const row of db
    .select({ id: user.id, username: user.username, avatar: user.avatar })
    .from(user)
    .all()) {
    if (row.avatar.trim()) {
      corpus.push({
        source: "user",
        id: row.id,
        label: `管理员 (${row.username}) 头像`,
        haystack: row.avatar,
      });
    }
  }

  for (const row of db
    .select()
    .from(siteSetting)
    .where(notLike(siteSetting.key, "private.%"))
    .all()) {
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

const API_FILE_ID_REGEX = /\/api\/media\/file\/(\d+)(?![0-9])/g;
const PATH_TOKEN_REGEX =
  /(?:https?:\/\/[^\s"'<>()[\]]+|\/[^\s"'<>()[\]]+|[A-Za-z0-9_%-]+\/[^\s"'<>()[\]]+|[A-Za-z0-9_%-]+\.[A-Za-z0-9]{2,8}(?:[?#][^\s"'<>()[\]]*)?)/g;

/**
 * Single-pass O(C + M) media reference scanner. Extracts referenced IDs, URLs,
 * and imagebed remote paths from each corpus entry once and resolves them
 * against indexed lookup maps in O(1), avoiding O(M * C) substring scans and
 * preventing `/api/media/file/1` from falsely matching `/api/media/file/10`.
 */
export function scanMediaReferences(
  db: AppDatabase,
  rows: Array<Pick<typeof media.$inferSelect, "id" | "remotePath" | "url">>,
): Map<number, MediaReferenceDto[]> {
  const result = new Map<number, MediaReferenceDto[]>();
  if (rows.length === 0) return result;

  const idSet = new Set<number>();
  const urlToIds = new Map<string, number[]>();
  const remotePathToIds = new Map<string, number[]>();
  const opaqueFallbackRows: Array<{ id: number; needle: string }> = [];

  const addIndex = (map: Map<string, number[]>, key: string, id: number) => {
    if (key.length < 4) return;
    const list = map.get(key);
    if (list) {
      if (!list.includes(id)) list.push(id);
    } else {
      map.set(key, [id]);
    }
  };

  for (const row of rows) {
    result.set(row.id, []);
    idSet.add(row.id);

    const cleanRemote = row.remotePath.trim().replace(/^\/+/, "");
    if (cleanRemote) {
      addIndex(remotePathToIds, cleanRemote, row.id);
      const decoded = safeDecode(cleanRemote);
      if (decoded !== cleanRemote) {
        addIndex(remotePathToIds, decoded, row.id);
      }
      // If a remotePath lacks both `/` and `.`, keep it in a tiny fallback list.
      if (!cleanRemote.includes("/") && !cleanRemote.includes(".")) {
        opaqueFallbackRows.push({ id: row.id, needle: cleanRemote });
      }
    }

    const cleanUrl = row.url.trim();
    if (cleanUrl) {
      addIndex(urlToIds, cleanUrl, row.id);
      const stripped = stripUrlTrailing(cleanUrl);
      if (stripped !== cleanUrl) {
        addIndex(urlToIds, stripped, row.id);
      }
    }
  }

  const rewriteCfg = readPublicMediaRewriteConfig(db);
  const corpus = collectCorpus(db);

  for (const entry of corpus) {
    const matchedIds = new Set<number>();
    const haystack = entry.haystack;

    if (haystack.includes("/api/media/file/")) {
      API_FILE_ID_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = API_FILE_ID_REGEX.exec(haystack)) !== null) {
        const id = Number.parseInt(match[1] ?? "", 10);
        if (idSet.has(id)) {
          matchedIds.add(id);
        }
      }
    }

    const markIds = (ids: number[] | undefined) => {
      if (!ids) return;
      for (const id of ids) matchedIds.add(id);
    };

    PATH_TOKEN_REGEX.lastIndex = 0;
    let tokenMatch: RegExpExecArray | null;
    while ((tokenMatch = PATH_TOKEN_REGEX.exec(haystack)) !== null) {
      const rawToken = tokenMatch[0];
      markIds(urlToIds.get(rawToken));

      const clean = stripUrlTrailing(rawToken);
      if (clean !== rawToken) {
        markIds(urlToIds.get(clean));
      }

      const trimmedLeading = clean.replace(/^\/+/, "");
      markIds(remotePathToIds.get(trimmedLeading));
      if (trimmedLeading.includes("%")) {
        markIds(remotePathToIds.get(safeDecode(trimmedLeading)));
      }

      const extractedRemote = extractImagebedRemotePath(clean, rewriteCfg);
      if (extractedRemote) {
        markIds(remotePathToIds.get(extractedRemote));
        if (extractedRemote.includes("%")) {
          markIds(remotePathToIds.get(safeDecode(extractedRemote)));
        }
      }

      const mIdx = clean.indexOf("/m/");
      if (mIdx >= 0) {
        const afterM = clean.slice(mIdx + 3).replace(/^\/+/, "");
        markIds(remotePathToIds.get(afterM));
        if (afterM.includes("%")) {
          markIds(remotePathToIds.get(safeDecode(afterM)));
        }
      }

      const fileIdx = clean.indexOf("/file/");
      if (fileIdx >= 0) {
        const afterFile = clean.slice(fileIdx + 6).replace(/^\/+/, "");
        markIds(remotePathToIds.get(afterFile));
        if (afterFile.includes("%")) {
          markIds(remotePathToIds.get(safeDecode(afterFile)));
        }
      }
    }

    for (const fallback of opaqueFallbackRows) {
      if (haystack.includes(fallback.needle)) {
        matchedIds.add(fallback.id);
      }
    }

    if (matchedIds.size > 0) {
      const ref: MediaReferenceDto = {
        source: entry.source,
        id: entry.id,
        label: entry.label,
      };
      for (const id of matchedIds) {
        result.get(id)!.push(ref);
      }
    }
  }

  return result;
}
