export const BOOK_STATUSES = ["reading", "read", "wish", "dropped"] as const;
export type BookStatusKey = (typeof BOOK_STATUSES)[number];

export const BOOK_STATUS_LABELS: Record<BookStatusKey, string> = {
  reading: "在读",
  read: "已读",
  wish: "想读",
  dropped: "搁置",
};
