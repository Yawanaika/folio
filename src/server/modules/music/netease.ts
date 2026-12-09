import "server-only";
import Meting from "@meting/core";
import { TtlCache } from "@/server/http/ttl-cache";
import { parseNeteaseIdList, type PlayableSong } from "./contracts";

interface RawMetingTrack {
  id: string;
  name: string;
  artist: string[];
  album?: string;
  pic_id: string;
  url_id: string;
}

export interface NeteaseResolveResult {
  songs: PlayableSong[];
  total: number;
  skipped: number;
  message: string;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_PLAYLISTS = 10;
const MAX_TRACKS = 100;
const CONCURRENCY = 5;
const FALLBACK_API = "https://api.injahow.cn/meting";
const PROBE_TIMEOUT_MS = 6_000;
const PROBE_BUDGET_MS = 12_000;

const cache = new TtlCache<NeteaseResolveResult>(40);

function toHttps(url: string | undefined): string {
  return (url || "").replace(/^http:\/\//, "https://");
}

function fallbackUrl(urlId: string): string {
  return `${FALLBACK_API}/?server=netease&type=url&id=${encodeURIComponent(urlId)}`;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;
  const size = Math.min(Math.max(1, limit), items.length);
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        results[idx] = await worker(items[idx]!);
      }
    }),
  );
  return results;
}

async function fallbackPlayable(
  urlId: string,
  deadline: number,
): Promise<boolean> {
  if (Date.now() > deadline) return false;
  try {
    const res = await fetch(fallbackUrl(urlId), {
      method: "HEAD",
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (res.status < 300 || res.status >= 400) return false;
    const loc = res.headers.get("location") ?? "";
    return /^https:\/\/[^/]*music\.126\.net\//.test(loc);
  } catch {
    return false;
  }
}

export async function resolveNeteaseSongs(params: {
  playlistId?: string;
  playlistIds?: string[];
  songIds?: string[];
}): Promise<NeteaseResolveResult> {
  const playlistIds = Array.from(
    new Set([
      ...parseNeteaseIdList(params.playlistId, MAX_PLAYLISTS),
      ...(params.playlistIds ?? [])
        .flatMap((id) => parseNeteaseIdList(id, MAX_PLAYLISTS)),
    ]),
  ).slice(0, MAX_PLAYLISTS);
  const songIds = (params.songIds ?? []).filter(Boolean).slice(0, 40);
  if (playlistIds.length === 0 && songIds.length === 0) {
    return { songs: [], total: 0, skipped: 0, message: "" };
  }

  const cacheKey =
    playlistIds.length > 0
      ? `pls:${playlistIds.join(",")}`
      : `ids:${songIds.join(",")}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const meting = new Meting("netease");
  meting.format(true);

  let rawTracks: RawMetingTrack[] = [];
  let failedPlaylists = 0;
  try {
    if (playlistIds.length > 0) {
      const batches = await mapWithConcurrency(
        playlistIds,
        Math.min(CONCURRENCY, playlistIds.length),
        async (plId) => {
          try {
            const raw = await meting.playlist(plId);
            const parsed = JSON.parse(raw) as unknown;
            if (Array.isArray(parsed)) return parsed as RawMetingTrack[];
            return [] as RawMetingTrack[];
          } catch {
            failedPlaylists++;
            return [] as RawMetingTrack[];
          }
        },
      );
      const seenTrackIds = new Set<string>();
      for (const track of batches.flat()) {
        const trackId = String(track.id ?? "");
        if (trackId && seenTrackIds.has(trackId)) continue;
        if (trackId) seenTrackIds.add(trackId);
        rawTracks.push(track);
      }
      if (rawTracks.length === 0 && failedPlaylists === playlistIds.length) {
        return {
          songs: [],
          total: 0,
          skipped: 0,
          message: "网易云音乐接口暂时不可达，已优先展示自定义曲目。",
        };
      }
    } else {
      const batch = await mapWithConcurrency(songIds, CONCURRENCY, async (id) => {
        try {
          const raw = await meting.song(id);
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) return parsed as RawMetingTrack[];
          return parsed ? [parsed as RawMetingTrack] : [];
        } catch {
          return [] as RawMetingTrack[];
        }
      });
      rawTracks = batch.flat();
    }
  } catch {
    return {
      songs: [],
      total: 0,
      skipped: 0,
      message: "网易云音乐接口暂时不可达，已优先展示自定义曲目。",
    };
  }

  const total = rawTracks.length;
  const limited = rawTracks.slice(0, MAX_TRACKS);
  const deadline = Date.now() + PROBE_BUDGET_MS;

  const resolved = await mapWithConcurrency(limited, CONCURRENCY, async (track) => {
    let src = "";
    try {
      const urlRaw = await meting.url(track.url_id, 320);
      const parsed = JSON.parse(urlRaw) as { url?: string };
      src = toHttps(parsed.url);
    } catch {
      // Fall through to fallback probe.
    }

    if (!src && track.url_id && (await fallbackPlayable(track.url_id, deadline))) {
      src = fallbackUrl(track.url_id);
    }

    let cover = "";
    try {
      const picRaw = await meting.pic(track.pic_id, 300);
      const parsed = JSON.parse(picRaw) as { url?: string };
      cover = toHttps(parsed.url);
    } catch {
      // Optional cover.
    }

    return {
      id: `netease:${track.id}`,
      title: track.name || "未知曲目",
      artist: Array.isArray(track.artist)
        ? track.artist.join(" / ")
        : String(track.artist || "未知音乐人"),
      album: track.album || "",
      cover,
      src,
      source: "netease" as const,
    };
  });

  const songs = resolved.filter((item) => item.src.length > 0);
  const skipped = resolved.length - songs.length;

  const notices: string[] = [];
  if (failedPlaylists > 0 && playlistIds.length > 1) {
    notices.push(`有 ${failedPlaylists} 个网易云歌单拉取失败，已展示其余歌单。`);
  }
  if (songs.length === 0 && total > 0) {
    notices.push(
      `网易云返回 ${total} 首曲目，但当前服务器地区或版权限制下均不可播放。`,
    );
  } else if (skipped > 0) {
    notices.push(`已跳过 ${skipped} 首受版权限制的网易云曲目。`);
  }
  const message = notices.join(" ");

  const result: NeteaseResolveResult = { songs, total, skipped, message };
  if (songs.length > 0) {
    cache.set(cacheKey, result, CACHE_TTL_MS);
  }
  return result;
}
