import "server-only";
import crypto from "node:crypto";
import Meting from "@meting/core";
import { getGlobalSingleton } from "@/server/cache/runtime-cache";
import { TtlCache } from "@/server/http/ttl-cache";
import {
  parseNeteaseIdList,
  type NeteaseTrialPolicy,
  type PlayableSong,
} from "./contracts";

interface RawNeteaseArtist {
  name?: string;
}

interface RawNeteaseAlbum {
  name?: string;
  picUrl?: string;
  pic_str?: string;
  pic?: number | string;
}

interface RawNeteaseTrack {
  id: number | string;
  name?: string;
  ar?: RawNeteaseArtist[];
  al?: RawNeteaseAlbum;
  dt?: number;
  fee?: number;
}

interface RawNeteaseFreeTrialInfo {
  start?: number;
  end?: number;
}

export interface RawNeteaseUrlItem {
  id?: number | string;
  url?: string | null;
  br?: number;
  size?: number;
  code?: number;
  time?: number;
  fee?: number;
  freeTrialInfo?: RawNeteaseFreeTrialInfo | null;
  uf?: { url?: string | null } | null;
}

export interface NeteaseResolveResult {
  songs: PlayableSong[];
  total: number;
  skipped: number;
  trialSkipped?: number;
  trialCount?: number;
  message: string;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_PLAYLISTS = 10;
const MAX_TRACKS = 100;
const CONCURRENCY = 5;
const FALLBACK_API = "https://api.injahow.cn/meting";
const PROBE_TIMEOUT_MS = 6_000;
const PROBE_BUDGET_MS = 12_000;

function getNeteaseCache(): TtlCache<NeteaseResolveResult> {
  return getGlobalSingleton(
    "music.neteaseResolveCache",
    () => new TtlCache<NeteaseResolveResult>(40),
  );
}

function getNeteaseInFlight(): Map<string, Promise<NeteaseResolveResult>> {
  return getGlobalSingleton(
    "music.neteaseInFlight",
    () => new Map<string, Promise<NeteaseResolveResult>>(),
  );
}

export function clearNeteaseResolveCache(): void {
  getNeteaseCache().clear();
}

function toHttps(url: string | undefined | null): string {
  return (url || "").replace(/^http:\/\//, "https://");
}

function fallbackUrl(urlId: string): string {
  return `${FALLBACK_API}/?server=netease&type=url&id=${encodeURIComponent(urlId)}`;
}

function buildCoverUrl(al: RawNeteaseAlbum | undefined): string {
  const raw = toHttps(al?.picUrl);
  if (!raw) return "";
  return raw.includes("?") ? raw : `${raw}?param=300y300`;
}

function extractPicId(al: RawNeteaseAlbum | undefined): string {
  if (!al) return "";
  if (al.picUrl) {
    const match = al.picUrl.match(/\/(\d+)\./);
    if (match?.[1]) return match[1];
  }
  if (al.pic_str) return String(al.pic_str);
  if (al.pic !== undefined && al.pic !== null) return String(al.pic);
  return "";
}

/**
 * Detects whether a resolved Netease audio stream is a truncated VIP trial clip
 * (typically 30s or 45s) rather than the full track.
 */
export function detectNeteaseTrial(params: {
  urlItem: RawNeteaseUrlItem | null | undefined;
  trackFee?: number;
  trackDurationMs?: number;
}): { isTrial: boolean; trialSeconds?: number } {
  const { urlItem, trackFee, trackDurationMs } = params;
  if (!urlItem) return { isTrial: false };

  const urlTimeMs =
    typeof urlItem.time === "number" && Number.isFinite(urlItem.time)
      ? urlItem.time
      : 0;
  const trialInfo = urlItem.freeTrialInfo;

  if (trialInfo && typeof trialInfo === "object") {
    const start =
      typeof trialInfo.start === "number" && Number.isFinite(trialInfo.start)
        ? trialInfo.start
        : null;
    const end =
      typeof trialInfo.end === "number" && Number.isFinite(trialInfo.end)
        ? trialInfo.end
        : null;
    if (start !== null && end !== null && end > start) {
      return { isTrial: true, trialSeconds: Math.round(end - start) };
    }
    const fallbackSec =
      urlTimeMs > 0 ? Math.max(1, Math.round(urlTimeMs / 1000)) : 30;
    return { isTrial: true, trialSeconds: fallbackSec };
  }

  // Defensive fallback if Netease omits freeTrialInfo on a clearly truncated VIP clip
  const effectiveFee = urlItem.fee ?? trackFee ?? 0;
  const fullMs =
    typeof trackDurationMs === "number" && Number.isFinite(trackDurationMs)
      ? trackDurationMs
      : 0;
  if (
    (effectiveFee === 1 || effectiveFee === 4) &&
    fullMs >= 90_000 &&
    urlTimeMs > 0 &&
    urlTimeMs <= 65_000 &&
    urlTimeMs < fullMs * 0.5
  ) {
    return {
      isTrial: true,
      trialSeconds: Math.max(1, Math.round(urlTimeMs / 1000)),
    };
  }

  return { isTrial: false };
}

const NETEASE_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const NETEASE_REQUEST_TIMEOUT_MS = 10_000;

async function readBoundedText(
  res: Response,
  maxBytes: number,
): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return res.text();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("Netease response exceeds maximum allowed size");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

function createNeteaseMetingClient(cookie?: string): Meting {
  const meting = new Meting("netease");
  meting.format(false);
  const trimmedCookie = cookie?.trim();
  if (trimmedCookie) {
    const baseCookie =
      meting.header?.Cookie?.trim() ||
      "osver=android; appver=8.7.01; os=android; __remember_me=true";
    meting.cookie(`${baseCookie}; ${trimmedCookie}`);
  }

  // Override @meting/core's _curl transport to enforce HTTPS (preventing
  // cleartext transmission of the admin's MUSIC_U VIP cookie), cap response
  // size, block redirects, and avoid 3x20s retry storms.
  const client = meting as unknown as {
    header: Record<string, string>;
    info: { statusCode: number; headers: Record<string, string> } | null;
    raw: string | null;
    error: string | null;
    status: string | null;
    _curl: (
      url: string,
      payload?: Record<string, unknown> | string | Buffer | null,
    ) => Promise<unknown>;
  };

  client._curl = async (url, payload = null) => {
    const secureUrl = url.replace(/^http:\/\/music\.163\.com\//i, "https://music.163.com/");
    const headers: Record<string, string> = { ...client.header };
    let body: BodyInit | undefined;
    if (payload !== null && payload !== undefined) {
      if (typeof payload === "string" || Buffer.isBuffer(payload)) {
        body = payload as BodyInit;
      } else {
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(payload)) {
          params.set(k, String(v ?? ""));
        }
        body = params.toString();
        headers["Content-Type"] = "application/x-www-form-urlencoded";
      }
    }

    try {
      const response = await fetch(secureUrl, {
        method: payload ? "POST" : "GET",
        headers,
        body,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(NETEASE_REQUEST_TIMEOUT_MS),
      });
      client.info = {
        statusCode: response.status,
        headers: Object.fromEntries(response.headers.entries()),
      };
      client.raw = await readBoundedText(response, NETEASE_MAX_RESPONSE_BYTES);
      client.error = null;
      client.status = "";
    } catch (err) {
      const e = err as { name?: string; code?: string; message?: string };
      client.error = e?.name === "TimeoutError" || e?.name === "AbortError"
        ? "TIMEOUT"
        : e?.code || e?.name || "FETCH_ERROR";
      client.status = e?.message || "Request failed";
      client.raw = "";
    }
    return meting;
  };

  return meting;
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

function buildCookieFingerprint(cookie?: string): string {
  const trimmed = cookie?.trim();
  if (!trimmed) return "anon";
  return crypto
    .createHash("sha256")
    .update(trimmed)
    .digest("hex")
    .slice(0, 12);
}

export async function resolveNeteaseSongs(params: {
  playlistId?: string;
  playlistIds?: string[];
  songIds?: string[];
  cookie?: string;
  trialPolicy?: NeteaseTrialPolicy;
}): Promise<NeteaseResolveResult> {
  const playlistIds = Array.from(
    new Set([
      ...parseNeteaseIdList(params.playlistId, MAX_PLAYLISTS),
      ...(params.playlistIds ?? []).flatMap((id) =>
        parseNeteaseIdList(id, MAX_PLAYLISTS),
      ),
    ]),
  ).slice(0, MAX_PLAYLISTS);
  const songIds = (params.songIds ?? []).filter(Boolean).slice(0, 40);
  if (playlistIds.length === 0 && songIds.length === 0) {
    return {
      songs: [],
      total: 0,
      skipped: 0,
      trialSkipped: 0,
      trialCount: 0,
      message: "",
    };
  }

  const trialPolicy: NeteaseTrialPolicy = params.trialPolicy ?? "skip";
  const hasCookie = Boolean(params.cookie?.trim());
  const cacheKey = `${
    playlistIds.length > 0
      ? `pls:${playlistIds.join(",")}`
      : `ids:${songIds.join(",")}`
  }|${trialPolicy}|${buildCookieFingerprint(params.cookie)}`;

  const cache = getNeteaseCache();
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const inFlight = getNeteaseInFlight();
  const existingTask = inFlight.get(cacheKey);
  if (existingTask) return existingTask;

  const task = (async (): Promise<NeteaseResolveResult> => {
    let rawTracks: RawNeteaseTrack[] = [];
    let failedPlaylists = 0;
    if (playlistIds.length > 0) {
      const batches = await mapWithConcurrency(
        playlistIds,
        Math.min(CONCURRENCY, playlistIds.length),
        async (plId) => {
          try {
            // Instantiate a fresh @meting/core client per concurrent request
            // because Meting mutates `this.raw` / `this.error` on the instance.
            const client = createNeteaseMetingClient(params.cookie);
            const raw = await client.playlist(plId);
            const parsed = JSON.parse(raw) as {
              playlist?: { tracks?: RawNeteaseTrack[] };
            };
            const list = parsed?.playlist?.tracks;
            return Array.isArray(list) ? list : [];
          } catch {
            failedPlaylists++;
            return [] as RawNeteaseTrack[];
          }
        },
      );
      const seenTrackIds = new Set<string>();
      for (const track of batches.flat()) {
        const trackId = String(track.id ?? "");
        if (!trackId || seenTrackIds.has(trackId)) continue;
        seenTrackIds.add(trackId);
        rawTracks.push(track);
      }
      if (rawTracks.length === 0 && failedPlaylists === playlistIds.length) {
        return {
          songs: [],
          total: 0,
          skipped: 0,
          trialSkipped: 0,
          trialCount: 0,
          message: "网易云音乐接口暂时不可达，已优先展示自定义曲目。",
        };
      }
    } else {
      const batch = await mapWithConcurrency(
        songIds,
        CONCURRENCY,
        async (id) => {
          try {
            const client = createNeteaseMetingClient(params.cookie);
            const raw = await client.song(id);
            const parsed = JSON.parse(raw) as {
              songs?: RawNeteaseTrack[];
            };
            return Array.isArray(parsed?.songs) ? parsed.songs : [];
          } catch {
            return [] as RawNeteaseTrack[];
          }
        },
      );
      rawTracks = batch.flat();
    }

    const total = rawTracks.length;
    const limited = rawTracks.slice(0, MAX_TRACKS);
    const deadline = Date.now() + PROBE_BUDGET_MS;

    const resolved = await mapWithConcurrency(
      limited,
      CONCURRENCY,
      async (track) => {
        const trackId = String(track.id);
        const client = createNeteaseMetingClient(params.cookie);
        let src = "";
        let isTrial = false;
        let trialSeconds: number | undefined;

        try {
          const urlRaw = await client.url(trackId, 320);
          const parsed = JSON.parse(urlRaw) as { data?: RawNeteaseUrlItem[] };
          const item = parsed?.data?.[0];
          const rawUrl = item?.uf?.url || item?.url || "";
          src = toHttps(rawUrl);

          if (src) {
            const trial = detectNeteaseTrial({
              urlItem: item,
              trackFee: track.fee,
              trackDurationMs: track.dt,
            });
            isTrial = trial.isTrial;
            trialSeconds = trial.trialSeconds;
          }
        } catch {
          // Fall through to fallback probe.
        }

        if (
          !src &&
          track.fee !== 1 &&
          track.fee !== 4 &&
          (await fallbackPlayable(trackId, deadline))
        ) {
          src = fallbackUrl(trackId);
        }

        let cover = buildCoverUrl(track.al);
        if (!cover) {
          const picId = extractPicId(track.al);
          if (picId) {
            try {
              const picRaw = await client.pic(picId, 300);
              const parsed = JSON.parse(picRaw) as { url?: string };
              cover = toHttps(parsed.url);
            } catch {
              // Optional cover.
            }
          }
        }

        const artists = Array.isArray(track.ar)
          ? track.ar
              .map((a) => a.name?.trim())
              .filter((name): name is string => Boolean(name))
          : [];
        const durationSeconds =
          typeof track.dt === "number" && track.dt > 0
            ? Math.round(track.dt / 1000)
            : undefined;

        return {
          song: {
            id: `netease:${trackId}`,
            title: track.name?.trim() || "未知曲目",
            artist: artists.length > 0 ? artists.join(" / ") : "未知音乐人",
            album: track.al?.name?.trim() || "",
            cover,
            src,
            source: "netease" as const,
            ...(isTrial ? { isTrial: true, trialSeconds } : {}),
            ...(durationSeconds ? { durationSeconds } : {}),
          },
          hasUrl: src.length > 0,
          isTrial,
        };
      },
    );

    const songs: PlayableSong[] = [];
    let unavailableSkipped = 0;
    let trialSkipped = 0;
    let trialCount = 0;

    for (const entry of resolved) {
      if (!entry.hasUrl) {
        unavailableSkipped += 1;
        continue;
      }
      if (entry.isTrial) {
        if (trialPolicy === "skip") {
          trialSkipped += 1;
          continue;
        }
        trialCount += 1;
      }
      songs.push(entry.song);
    }

    const skipped = unavailableSkipped + trialSkipped;
    const notices: string[] = [];

    if (failedPlaylists > 0 && playlistIds.length > 1) {
      notices.push(`有 ${failedPlaylists} 个网易云歌单拉取失败，已展示其余歌单。`);
    }

    if (songs.length === 0 && total > 0) {
      if (trialSkipped > 0 && unavailableSkipped === 0) {
        notices.push(
          `歌单共 ${total} 首曲目，均为网易云 VIP 试听曲目（30~45 秒）且已按设置跳过。`,
        );
      } else {
        notices.push(
          `网易云返回 ${total} 首曲目，当前无完整可播放音源（${trialSkipped > 0 ? `含 ${trialSkipped} 首 VIP 试听、` : ""}${unavailableSkipped} 首版权受限）。`,
        );
      }
    } else {
      if (trialSkipped > 0 && unavailableSkipped > 0) {
        notices.push(
          `已自动跳过 ${trialSkipped} 首网易云 VIP 试听曲目（30~45 秒）与 ${unavailableSkipped} 首无版权曲目。`,
        );
      } else if (trialSkipped > 0) {
        notices.push(
          `已自动跳过 ${trialSkipped} 首网易云 VIP 试听曲目（30~45 秒）。`,
        );
      } else if (unavailableSkipped > 0) {
        notices.push(`已跳过 ${unavailableSkipped} 首受版权限制的网易云曲目。`);
      }

      if (trialCount > 0) {
        notices.push(`其中 ${trialCount} 首为网易云 VIP 试听片段，已在曲目单中标注。`);
      }
    }

    if (hasCookie && (trialSkipped > 0 || trialCount > 0)) {
      notices.push("（当前配置的网易云 Cookie 可能已失效或非黑胶 VIP）");
    }

    const message = notices.join(" ");
    const result: NeteaseResolveResult = {
      songs,
      total,
      skipped,
      trialSkipped,
      trialCount,
      message,
    };

    if (songs.length > 0 || trialSkipped > 0) {
      cache.set(cacheKey, result, CACHE_TTL_MS);
    }
    return result;
  })().finally(() => {
    inFlight.delete(cacheKey);
  });

  inFlight.set(cacheKey, task);
  return task;
}
