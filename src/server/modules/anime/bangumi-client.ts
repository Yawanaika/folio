import "server-only";
import { errors } from "@/server/http/errors";
import {
  ANIME_MEDIA_TYPE_TO_BGM,
  ANIME_STATUS_TO_BGM_TYPE,
  BGM_TYPE_TO_ANIME_STATUS,
  buildBangumiUserUrl,
  type AnimeMediaType,
  type AnimeStatus,
  type BangumiProfileDto,
} from "./contracts";

const BANGUMI_API_BASE = "https://api.bgm.tv";
const PAGE_LIMIT = 50;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_SUMMARY_LENGTH = 500;

export interface FetchedBangumiAnimeItem {
  subjectId: number;
  subjectType: number;
  status: AnimeStatus;
  name: string;
  nameCn: string;
  shortSummary: string;
  airDate: string;
  airYear: number | null;
  eps: number;
  epStatus: number;
  volumes: number;
  volStatus: number;
  userRate: number;
  bgmScore: number;
  bgmRank: number;
  userComment: string;
  userTags: string[];
  subjectTags: string[];
  coverLarge: string;
  coverCommon: string;
  coverMedium: string;
  isPrivate: boolean;
  bgmUpdatedAtMs: number;
}

export interface BangumiSyncPayload {
  profile: BangumiProfileDto;
  items: FetchedBangumiAnimeItem[];
  syncedAtMs: number;
}

export interface FetchBangumiOptions {
  fetchImpl?: typeof fetch;
  username: string;
  accessToken?: string | null;
  userAgent: string;
  mediaTypes: AnimeMediaType[];
  statuses: AnimeStatus[];
  includePrivate: boolean;
  maxPerStatus: number;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function asString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function asNonNegInt(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
    return Math.floor(v);
  }
  return 0;
}

function asScore(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
    return Math.round(Math.min(10, v) * 10) / 10;
  }
  return 0;
}

function sanitizeImageUrl(raw: unknown): string {
  const value = asString(raw);
  if (!value) return "";
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "http:") {
      parsed.protocol = "https:";
    }
    if (parsed.protocol !== "https:") return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

function parseAirYear(dateStr: string): number | null {
  const match = dateStr.match(/^(\d{4})/);
  if (!match?.[1]) return null;
  const year = Number.parseInt(match[1], 10);
  if (year < 1900 || year > 2100) return null;
  return year;
}

function parseTimestampMs(raw: unknown, fallbackMs: number): number {
  if (typeof raw === "string" && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return fallbackMs;
}

function normalizeTextSnippet(raw: unknown, maxLen: number): string {
  const str = asString(raw).replace(/\s+/g, " ").trim();
  if (str.length <= maxLen) return str;
  return `${str.slice(0, maxLen - 1)}…`;
}

async function fetchBangumiJson(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      throw errors.upstream("连接 Bangumi API 超时，请稍后重试");
    }
    throw errors.upstream(
      `请求 Bangumi API 失败：${err instanceof Error ? err.message : "网络异常"}`,
    );
  }

  if (response.status === 404) {
    throw errors.notFound(
      "未找到对应的 Bangumi 用户或收藏数据，请确认用户名 / UID 是否正确",
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw errors.upstream(
      "Bangumi 鉴权失败（Access Token 无效、已过期或 User-Agent 被拒）",
    );
  }
  if (response.status === 429) {
    throw errors.upstream("Bangumi API 触发限流，请稍后再试");
  }
  if (!response.ok) {
    throw errors.upstream(`Bangumi API 返回异常状态码：HTTP ${response.status}`);
  }

  try {
    return await response.json();
  } catch {
    throw errors.upstream("Bangumi API 返回内容不是有效的 JSON");
  }
}

function parseProfile(
  raw: unknown,
  fallbackUsername: string,
): BangumiProfileDto {
  const obj = asRecord(raw);
  if (!obj) {
    throw errors.upstream("Bangumi 用户资料响应格式异常");
  }
  const id = asNonNegInt(obj.id);
  const username = asString(obj.username) || fallbackUsername;
  const nickname = asString(obj.nickname) || username;
  const sign = normalizeTextSnippet(obj.sign, 200);
  const avatar = asRecord(obj.avatar);
  const avatarUrl =
    sanitizeImageUrl(avatar?.large) ||
    sanitizeImageUrl(avatar?.medium) ||
    sanitizeImageUrl(avatar?.small);

  return {
    id,
    username,
    nickname,
    sign,
    avatarUrl,
    profileUrl: buildBangumiUserUrl(username),
  };
}

function parseCollectionEntry(
  raw: unknown,
  expectedSubjectType: number,
  fallbackStatus: AnimeStatus,
  nowMs: number,
): FetchedBangumiAnimeItem | null {
  const obj = asRecord(raw);
  if (!obj) return null;

  const subject = asRecord(obj.subject);
  const subjectId = asNonNegInt(obj.subject_id) || asNonNegInt(subject?.id);
  if (subjectId <= 0) return null;

  const subjectType =
    asNonNegInt(obj.subject_type) ||
    asNonNegInt(subject?.type) ||
    expectedSubjectType;
  if (subjectType !== expectedSubjectType) return null;

  const rawType = asNonNegInt(obj.type);
  const status = BGM_TYPE_TO_ANIME_STATUS[rawType] ?? fallbackStatus;
  const isPrivate = obj.private === true;

  const name = asString(subject?.name) || `#${subjectId}`;
  const nameCn = asString(subject?.name_cn);
  const shortSummary = normalizeTextSnippet(
    subject?.short_summary ?? subject?.summary,
    MAX_SUMMARY_LENGTH,
  );
  const airDate = asString(subject?.date);
  const airYear = parseAirYear(airDate);
  const eps = asNonNegInt(subject?.eps);
  const epStatus = asNonNegInt(obj.ep_status);
  const volumes = asNonNegInt(subject?.volumes);
  const volStatus = asNonNegInt(obj.vol_status);
  const userRate = Math.min(10, asNonNegInt(obj.rate));
  const bgmScore = asScore(subject?.score);
  const bgmRank = asNonNegInt(subject?.rank);
  const userComment = asString(obj.comment).slice(0, 1000);

  const userTags = Array.isArray(obj.tags)
    ? obj.tags
        .map((t) => asString(t))
        .filter(Boolean)
        .slice(0, 12)
    : [];

  const subjectTags = Array.isArray(subject?.tags)
    ? subject.tags
        .map((entry) => {
          if (typeof entry === "string") return entry.trim();
          const rec = asRecord(entry);
          return asString(rec?.name);
        })
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const images = asRecord(subject?.images);
  const coverLarge = sanitizeImageUrl(images?.large);
  const coverCommon = sanitizeImageUrl(images?.common);
  const coverMedium =
    sanitizeImageUrl(images?.medium) || sanitizeImageUrl(images?.small);

  const bgmUpdatedAtMs = parseTimestampMs(obj.updated_at, nowMs);

  return {
    subjectId,
    subjectType,
    status,
    name,
    nameCn,
    shortSummary,
    airDate,
    airYear,
    eps,
    epStatus,
    volumes,
    volStatus,
    userRate,
    bgmScore,
    bgmRank,
    userComment,
    userTags,
    subjectTags,
    coverLarge,
    coverCommon,
    coverMedium,
    isPrivate,
    bgmUpdatedAtMs,
  };
}

export async function fetchBangumiAnimeSnapshot(
  opts: FetchBangumiOptions,
): Promise<BangumiSyncPayload> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const nowMs = Date.now();
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": opts.userAgent,
  };
  if (opts.accessToken) {
    headers.Authorization = `Bearer ${opts.accessToken}`;
  }

  const encodedUser = encodeURIComponent(opts.username);
  const profileRaw = await fetchBangumiJson(
    fetchImpl,
    `${BANGUMI_API_BASE}/v0/users/${encodedUser}`,
    headers,
  );
  const profile = parseProfile(profileRaw, opts.username);
  const collectionUser = encodeURIComponent(profile.username || opts.username);

  const deduped = new Map<number, FetchedBangumiAnimeItem>();
  const uniqueMediaTypes = Array.from(
    new Set(opts.mediaTypes.length > 0 ? opts.mediaTypes : (["anime"] as const)),
  );
  const uniqueStatuses = Array.from(new Set(opts.statuses));

  for (const mediaType of uniqueMediaTypes) {
    const bgmSubjectType = ANIME_MEDIA_TYPE_TO_BGM[mediaType];
    for (const status of uniqueStatuses) {
      const bgmType = ANIME_STATUS_TO_BGM_TYPE[status];
      let offset = 0;
      let collectedForStatus = 0;

      while (collectedForStatus < opts.maxPerStatus) {
        const remaining = opts.maxPerStatus - collectedForStatus;
        const limit = Math.min(PAGE_LIMIT, remaining);
        const url = `${BANGUMI_API_BASE}/v0/users/${collectionUser}/collections?subject_type=${bgmSubjectType}&type=${bgmType}&limit=${limit}&offset=${offset}`;
        const payload = asRecord(
          await fetchBangumiJson(fetchImpl, url, headers),
        );
        const rows = Array.isArray(payload?.data) ? payload.data : [];
        const total = asNonNegInt(payload?.total);

        if (rows.length === 0) {
          break;
        }

        for (const row of rows) {
          const parsed = parseCollectionEntry(
            row,
            bgmSubjectType,
            status,
            nowMs,
          );
          if (!parsed) continue;
          if (parsed.isPrivate && !opts.includePrivate) continue;

          const existing = deduped.get(parsed.subjectId);
          if (!existing || parsed.bgmUpdatedAtMs >= existing.bgmUpdatedAtMs) {
            deduped.set(parsed.subjectId, parsed);
          }
        }

        collectedForStatus += rows.length;
        offset += rows.length;

        if (rows.length < limit) {
          break;
        }
        if (total > 0 && offset >= total) {
          break;
        }
      }
    }
  }

  const items = Array.from(deduped.values()).sort(
    (a, b) => b.bgmUpdatedAtMs - a.bgmUpdatedAtMs,
  );

  return {
    profile,
    items,
    syncedAtMs: Date.now(),
  };
}
