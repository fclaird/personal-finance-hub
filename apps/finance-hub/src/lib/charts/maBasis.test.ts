import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { zonedUtcSeconds } from "@/lib/charts/bars";
import { alignMaToChart, blendedDailySma, blendedWeeklySma, dailyMaByDate, weeklyMaByDate } from "@/lib/charts/maBasis";

describe("daily moving average alignment", () => {
  it("uses each session's daily close, including an intraday bar on that day", () => {
    const byDate = dailyMaByDate(
      [
        { time: "2024-01-02", close: 10 },
        { time: "2024-01-03", close: 20 },
        { time: "2024-01-04", close: 30 },
      ],
      2,
      "sma",
    );
    assert.equal(byDate.get("2024-01-02"), undefined);
    assert.equal(byDate.get("2024-01-03"), 15);
    assert.equal(byDate.get("2024-01-04"), 25);
    const intraday = zonedUtcSeconds(2024, 1, 4, 10, 0);
    const aligned = alignMaToChart(["2024-01-03", intraday], "5m", byDate);
    assert.deepEqual(aligned, [15, 25]);
  });
});

describe("blended daily SMA", () => {
  const daily = [
    { time: "2024-01-02", close: 10 },
    { time: "2024-01-03", close: 30 },
    { time: "2024-01-04", close: 50 },
  ];

  it("moves with each bar and matches the daily SMA at the session close", () => {
    const jan3morning = { time: zonedUtcSeconds(2024, 1, 3, 10, 0), close: 16 };
    const jan3close = { time: zonedUtcSeconds(2024, 1, 3, 16, 0), close: 30 };
    const jan3after = { time: zonedUtcSeconds(2024, 1, 3, 19, 0), close: 28 };
    const jan4open = { time: zonedUtcSeconds(2024, 1, 4, 9, 35), close: 40 };
    const jan4close = { time: zonedUtcSeconds(2024, 1, 4, 16, 0), close: 50 };
    const values = blendedDailySma([jan3morning, jan3close, jan3after, jan4open, jan4close], daily, 2);
    assert.deepEqual(values, [(10 + 16) / 2, (10 + 30) / 2, (10 + 28) / 2, (30 + 40) / 2, (30 + 50) / 2]);
    assert.equal(values[1], 20);
    assert.equal(values[4], 40);
    assert.notEqual(values[3], values[1]);
  });

  it("stays empty until the prior completed days fill the window", () => {
    const bar = { time: zonedUtcSeconds(2024, 1, 3, 10, 0), close: 16 };
    assert.deepEqual(blendedDailySma([bar], daily, 3), [null]);
    const later = { time: zonedUtcSeconds(2024, 1, 4, 10, 0), close: 40 };
    assert.deepEqual(blendedDailySma([later], daily, 3), [(10 + 30 + 40) / 3]);
    assert.deepEqual(blendedDailySma([later], daily.slice(0, 1), 20), [null]);
  });
});

describe("blended weekly SMA", () => {
  const daily = [
    { time: "2024-01-01", close: 10 },
    { time: "2024-01-05", close: 12 },
    { time: "2024-01-08", close: 20 },
    { time: "2024-01-12", close: 30 },
    { time: "2024-01-15", close: 40 },
    { time: "2024-01-17", close: 44 },
  ];

  it("uses prior completed weeks plus the current bar on daily and intraday bars", () => {
    const midWeek = { time: "2024-01-08", close: 20 };
    const weekClose = { time: "2024-01-12", close: 30 };
    const nextWeek = { time: zonedUtcSeconds(2024, 1, 15, 10, 30), close: 40 };
    const later = { time: "2024-01-17", close: 44 };
    const values = blendedWeeklySma([midWeek, weekClose, nextWeek, later], daily, 2);
    assert.deepEqual(values, [(12 + 20) / 2, (12 + 30) / 2, (30 + 40) / 2, (30 + 44) / 2]);
    assert.equal(values[1], 21);
    assert.notEqual(values[2], values[1]);
  });

  it("shows nothing when fewer than period-1 weeks are complete", () => {
    const first = { time: "2024-01-03", close: 11 };
    assert.deepEqual(blendedWeeklySma([first], daily, 2), [null]);
    const intraday = { time: zonedUtcSeconds(2024, 1, 17, 11, 0), close: 44 };
    assert.deepEqual(blendedWeeklySma([intraday], daily, 200), [null]);
  });
});

describe("weekly moving average", () => {
  it("steps from completed weeks and stays empty until the window is full", () => {
    const daily = [
      { time: "2024-01-01", close: 10 },
      { time: "2024-01-05", close: 12 },
      { time: "2024-01-08", close: 20 },
      { time: "2024-01-12", close: 30 },
      { time: "2024-01-15", close: 40 },
      { time: "2024-01-17", close: 44 },
    ];
    const byDate = weeklyMaByDate(daily, 2, "sma");
    assert.equal(byDate.get("2024-01-08"), undefined);
    assert.equal(byDate.get("2024-01-15"), (12 + 30) / 2);
    assert.equal(byDate.get("2024-01-17"), (12 + 30) / 2);
    const aligned = alignMaToChart(["2024-01-15", "2024-01-17"], "1d", byDate);
    assert.deepEqual(aligned, [(12 + 30) / 2, (12 + 30) / 2]);
  });

  it("does not invent a 200-week average from a short history", () => {
    const daily = Array.from({ length: 30 }, (_, i) => {
      const dt = new Date(Date.UTC(2024, 0, 1 + i));
      return { time: dt.toISOString().slice(0, 10), close: 100 + i };
    });
    const byDate = weeklyMaByDate(daily, 200, "sma");
    assert.equal(byDate.size, 0);
  });
});
