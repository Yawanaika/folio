import type { VisitDeviceType } from "@/server/db/schema";

export interface ViewResult {
  views: number;
  counted: boolean;
}

export interface LikeResult {
  likes: number;
  liked: boolean;
}

export interface SiteViewsStats {
  totalViews: number;
  todayViews: number;
  totalVisitors: number;
  todayVisitors: number;
}

export interface SiteViewRecordResult extends SiteViewsStats {
  counted: boolean;
}

export interface SiteVisitMeta {
  referrerHost?: string;
  deviceType?: VisitDeviceType;
}

export interface DailyVisitPoint {
  day: string;
  views: number;
  visitors: number;
  hits: number;
}

export interface TopPageStat {
  path: string;
  views: number;
  visitors: number;
  hits: number;
}

export interface ReferrerStat {
  host: string;
  views: number;
  visitors: number;
}

export interface DeviceStat {
  device: VisitDeviceType;
  views: number;
  visitors: number;
}

export interface NotFoundStat {
  id: number;
  path: string;
  hitCount: number;
  lastReferrerHost: string;
  lastSeenAt: string;
}

export interface SiteAnalyticsSummary {
  days: number;
  totalViews: number;
  totalVisitors: number;
  todayViews: number;
  todayVisitors: number;
  rangeViews: number;
  rangeVisitors: number;
  rangeHits: number;
  daily: DailyVisitPoint[];
  topPages: TopPageStat[];
  topReferrers: ReferrerStat[];
  devices: DeviceStat[];
  topNotFound?: NotFoundStat[];
}
