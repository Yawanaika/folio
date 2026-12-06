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
}

export interface SiteViewRecordResult extends SiteViewsStats {
  counted: boolean;
}
