import { describe, expect, it } from "vitest";
import {
  buildActivityHeatmap,
  getActivityHeatmapStartDate,
} from "./activity-heatmap";

describe("activity-heatmap", () => {
  it("aligns start date to Monday and builds exact weeks * 7 cells", () => {
    // 2026-12-12 is a Saturday
    const now = new Date(2026, 11, 12, 13, 0, 0);
    const start = getActivityHeatmapStartDate(18, now);
    expect(start.getDay()).toBe(1); // Monday

    const result = buildActivityHeatmap({
      postDates: [new Date(2026, 11, 12, 9, 30, 0)],
      memoDates: [
        new Date(2026, 11, 12, 10, 0, 0),
        new Date(2026, 11, 11, 21, 0, 0),
      ],
      weeks: 18,
      now,
    });

    expect(result.weeks).toBe(18);
    expect(result.cells).toHaveLength(18 * 7);
    expect(result.totalPosts).toBe(1);
    expect(result.totalMemos).toBe(2);
    expect(result.activeDays).toBe(2);

    const todayCell = result.cells.find((c) => c.date === "2026-12-12");
    expect(todayCell).toBeDefined();
    expect(todayCell?.isToday).toBe(true);
    expect(todayCell?.isFuture).toBe(false);
    expect(todayCell?.posts).toBe(1);
    expect(todayCell?.memos).toBe(1);
    expect(todayCell?.level).toBe(2);

    // Sunday 2026-12-13 is in the current week but after `now`
    const tomorrowCell = result.cells.find((c) => c.date === "2026-12-13");
    expect(tomorrowCell?.isFuture).toBe(true);
    expect(tomorrowCell?.total).toBe(0);
    expect(result.monthMarkers.length).toBeGreaterThanOrEqual(3);
  });

  it("caps level at 4 for high-activity days and ignores future dates", () => {
    const now = new Date(2026, 11, 10, 12, 0, 0); // Thursday
    const result = buildActivityHeatmap({
      postDates: [
        new Date(2026, 11, 10, 8, 0, 0),
        new Date(2026, 11, 10, 9, 0, 0),
        new Date(2026, 11, 11, 9, 0, 0), // future
      ],
      memoDates: [
        new Date(2026, 11, 10, 10, 0, 0),
        new Date(2026, 11, 10, 11, 0, 0),
        new Date(2026, 11, 10, 11, 30, 0),
      ],
      weeks: 6,
      now,
    });

    const todayCell = result.cells.find((c) => c.date === "2026-12-10");
    expect(todayCell?.total).toBe(5);
    expect(todayCell?.level).toBe(4);
    expect(result.totalPosts).toBe(2);
    expect(result.totalMemos).toBe(3);
  });
});
