import { describe, expect, it } from "vitest";
import {
  buildActivityHeatmap,
  getActivityHeatmapStartDate,
} from "./activity-heatmap";

describe("activity-heatmap", () => {
  it("aligns start date to Monday in Asia/Shanghai and builds exact weeks * 7 cells", () => {
    // 2026-12-12 01:00 CST (still 2026-12-11 17:00 UTC) must classify as 2026-12-12 in Shanghai
    const now = new Date("2026-12-12T01:00:00+08:00");
    const start = getActivityHeatmapStartDate(18, now);
    const startWeekday = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: "Asia/Shanghai",
    }).format(start);
    expect(startWeekday).toBe("Mon");

    const result = buildActivityHeatmap({
      postDates: [new Date("2026-12-12T00:30:00+08:00")],
      memoDates: [
        new Date("2026-12-12T00:45:00+08:00"),
        new Date("2026-12-11T21:00:00+08:00"),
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
    const now = new Date("2026-12-10T12:00:00+08:00"); // Thursday
    const result = buildActivityHeatmap({
      postDates: [
        new Date("2026-12-10T08:00:00+08:00"),
        new Date("2026-12-10T09:00:00+08:00"),
        new Date("2026-12-11T09:00:00+08:00"), // future
      ],
      memoDates: [
        new Date("2026-12-10T10:00:00+08:00"),
        new Date("2026-12-10T11:00:00+08:00"),
        new Date("2026-12-10T11:30:00+08:00"),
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
