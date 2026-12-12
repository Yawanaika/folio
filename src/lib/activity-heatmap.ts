export interface ActivityDayCell {
  date: string;
  label: string;
  posts: number;
  memos: number;
  total: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  isFuture: boolean;
}

export interface ActivityMonthMarker {
  colIndex: number;
  label: string;
}

export interface ActivityHeatmapData {
  weeks: number;
  cells: ActivityDayCell[];
  totalPosts: number;
  totalMemos: number;
  activeDays: number;
  monthMarkers: ActivityMonthMarker[];
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function toEditorialLabel(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}.${m}.${d}`;
}

function toLevel(total: number): 0 | 1 | 2 | 3 | 4 {
  if (total <= 0) return 0;
  if (total === 1) return 1;
  if (total === 2) return 2;
  if (total === 3) return 3;
  return 4;
}

/**
 * Returns the Monday-aligned start Date (local 00:00:00) for a heatmap
 * spanning `weeks` calendar weeks ending with the week containing `now`.
 */
export function getActivityHeatmapStartDate(
  weeks = 18,
  now: Date = new Date(),
): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Convert JS getDay() (Sun=0..Sat=6) to ISO Monday-based offset (Mon=0..Sun=6)
  const dayOfWeek = (today.getDay() + 6) % 7;
  const currentWeekMonday = new Date(today);
  currentWeekMonday.setDate(today.getDate() - dayOfWeek);

  const start = new Date(currentWeekMonday);
  start.setDate(currentWeekMonday.getDate() - (weeks - 1) * 7);
  return start;
}

/**
 * Builds an editorial activity matrix (columns = weeks, rows = Mon..Sun)
 * aggregating public posts/notes and memos.
 */
export function buildActivityHeatmap(params: {
  postDates: Date[];
  memoDates: Date[];
  weeks?: number;
  now?: Date;
}): ActivityHeatmapData {
  const weeks = Math.max(4, Math.min(52, params.weeks ?? 18));
  const now = params.now ?? new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toLocalDateKey(today);
  const start = getActivityHeatmapStartDate(weeks, today);

  const postCounts = new Map<string, number>();
  const memoCounts = new Map<string, number>();

  for (const d of params.postDates) {
    if (Number.isNaN(d.getTime())) continue;
    const key = toLocalDateKey(d);
    postCounts.set(key, (postCounts.get(key) ?? 0) + 1);
  }

  for (const d of params.memoDates) {
    if (Number.isNaN(d.getTime())) continue;
    const key = toLocalDateKey(d);
    memoCounts.set(key, (memoCounts.get(key) ?? 0) + 1);
  }

  const cells: ActivityDayCell[] = [];
  const monthMarkers: ActivityMonthMarker[] = [];
  let totalPosts = 0;
  let totalMemos = 0;
  let activeDays = 0;
  let lastMarkedMonth = -1;

  for (let col = 0; col < weeks; col += 1) {
    const weekStart = new Date(start);
    weekStart.setDate(start.getDate() + col * 7);

    // Pick month label from the week's Monday (or Thursday for first column)
    const refDate =
      col === 0
        ? new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 3)
        : weekStart;
    const monthNum = refDate.getMonth() + 1;
    const lastMarker = monthMarkers[monthMarkers.length - 1];
    if (
      monthNum !== lastMarkedMonth &&
      (!lastMarker || col - lastMarker.colIndex >= 3)
    ) {
      monthMarkers.push({ colIndex: col, label: `${monthNum}月` });
      lastMarkedMonth = monthNum;
    }

    for (let row = 0; row < 7; row += 1) {
      const cellDate = new Date(start);
      cellDate.setDate(start.getDate() + col * 7 + row);
      const key = toLocalDateKey(cellDate);
      const isFuture = cellDate.getTime() > today.getTime();
      const posts = isFuture ? 0 : (postCounts.get(key) ?? 0);
      const memos = isFuture ? 0 : (memoCounts.get(key) ?? 0);
      const total = posts + memos;

      if (total > 0) {
        totalPosts += posts;
        totalMemos += memos;
        activeDays += 1;
      }

      cells.push({
        date: key,
        label: toEditorialLabel(cellDate),
        posts,
        memos,
        total,
        level: toLevel(total),
        isToday: key === todayKey,
        isFuture,
      });
    }
  }

  return {
    weeks,
    cells,
    totalPosts,
    totalMemos,
    activeDays,
    monthMarkers,
  };
}
