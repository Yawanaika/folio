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

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Extracts calendar Y/M/D and ISO weekday (Mon=0..Sun=6) in fixed Asia/Shanghai
 * (UTC+8, no DST), avoiding Docker UTC drift and slow Intl allocations in loops.
 */
function shanghaiParts(ms: number): {
  year: number;
  month: number;
  day: number;
  isoWeekday: number;
} {
  const shifted = new Date(ms + SHANGHAI_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    isoWeekday: (shifted.getUTCDay() + 6) % 7,
  };
}

function shanghaiMidnightMs(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day) - SHANGHAI_OFFSET_MS;
}

function toShanghaiDateKey(ms: number): string {
  const p = shanghaiParts(ms);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

function toLevel(total: number): 0 | 1 | 2 | 3 | 4 {
  if (total <= 0) return 0;
  if (total === 1) return 1;
  if (total === 2) return 2;
  if (total === 3) return 3;
  return 4;
}

/**
 * Returns the Monday-aligned start Date (Asia/Shanghai 00:00:00) for a heatmap
 * spanning `weeks` calendar weeks ending with the week containing `now`.
 */
export function getActivityHeatmapStartDate(
  weeks = 18,
  now: Date = new Date(),
): Date {
  const p = shanghaiParts(now.getTime());
  const todayMidnightMs = shanghaiMidnightMs(p.year, p.month, p.day);
  const currentWeekMondayMs = todayMidnightMs - p.isoWeekday * DAY_MS;
  return new Date(currentWeekMondayMs - (weeks - 1) * 7 * DAY_MS);
}

/**
 * Builds an editorial activity matrix (columns = weeks, rows = Mon..Sun)
 * aggregating public posts/notes and memos in Asia/Shanghai calendar days.
 */
export function buildActivityHeatmap(params: {
  postDates: Date[];
  memoDates: Date[];
  weeks?: number;
  now?: Date;
}): ActivityHeatmapData {
  const weeks = Math.max(4, Math.min(52, params.weeks ?? 18));
  const now = params.now ?? new Date();
  const todayParts = shanghaiParts(now.getTime());
  const todayMidnightMs = shanghaiMidnightMs(
    todayParts.year,
    todayParts.month,
    todayParts.day,
  );
  const todayKey = `${todayParts.year}-${pad2(todayParts.month)}-${pad2(todayParts.day)}`;
  const startMs = getActivityHeatmapStartDate(weeks, now).getTime();

  const postCounts = new Map<string, number>();
  const memoCounts = new Map<string, number>();

  for (const d of params.postDates) {
    const ms = d.getTime();
    if (Number.isNaN(ms)) continue;
    const key = toShanghaiDateKey(ms);
    postCounts.set(key, (postCounts.get(key) ?? 0) + 1);
  }

  for (const d of params.memoDates) {
    const ms = d.getTime();
    if (Number.isNaN(ms)) continue;
    const key = toShanghaiDateKey(ms);
    memoCounts.set(key, (memoCounts.get(key) ?? 0) + 1);
  }

  const cells: ActivityDayCell[] = [];
  const monthMarkers: ActivityMonthMarker[] = [];
  let totalPosts = 0;
  let totalMemos = 0;
  let activeDays = 0;
  let lastMarkedMonth = -1;

  for (let col = 0; col < weeks; col += 1) {
    const weekStartMs = startMs + col * 7 * DAY_MS;

    // Pick month label from the week's Monday (or Thursday for first column)
    const refParts = shanghaiParts(
      col === 0 ? weekStartMs + 3 * DAY_MS : weekStartMs,
    );
    const monthNum = refParts.month;
    const lastMarker = monthMarkers[monthMarkers.length - 1];
    if (
      monthNum !== lastMarkedMonth &&
      (!lastMarker || col - lastMarker.colIndex >= 3)
    ) {
      monthMarkers.push({ colIndex: col, label: `${monthNum}月` });
      lastMarkedMonth = monthNum;
    }

    for (let row = 0; row < 7; row += 1) {
      const cellMs = weekStartMs + row * DAY_MS;
      const cp = shanghaiParts(cellMs);
      const yStr = String(cp.year);
      const mStr = pad2(cp.month);
      const dStr = pad2(cp.day);
      const key = `${yStr}-${mStr}-${dStr}`;
      const isFuture = cellMs > todayMidnightMs;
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
        label: `${yStr}.${mStr}.${dStr}`,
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
