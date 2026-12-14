import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { zonedUtcSeconds } from "@/lib/charts/bars";
import { alignMaToChart, dailyMaByDate, interpolatedDailySma, interpolatedWeeklySma, weeklyMaByDate } from "@/lib/charts/maBasis";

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

describe("interpolated daily SMA", () => {
  const daily = [
    { time: "2024-01-02", close: 10 },
    { time: "2024-01-03", close: 30 },
    { time: "2024-01-04", close: 50 },
    { time: "2024-01-05", close: 70 },
  ];
  const jan3close = { time: zonedUtcSeconds(2024, 1, 3, 15, 55), close: 30 };
  const jan4pre = { time: zonedUtcSeconds(2024, 1, 4, 8, 0), close: 36 };
  const jan4mid = { time: zonedUtcSeconds(2024, 1, 4, 12, 0), close: 44 };
  const jan4close = { time: zonedUtcSeconds(2024, 1, 4, 15, 55), close: 50 };
  const jan4after = { time: zonedUtcSeconds(2024, 1, 4, 19, 0), close: 48 };
  const jan5mid = { time: zonedUtcSeconds(2024, 1, 5, 11, 0), close: 60 };
  const jan5last = { time: zonedUtcSeconds(2024, 1, 5, 15, 55), close: 70 };

  it("lands on the true daily SMA at each finished session close and stays monotone between anchors", () => {
    const values = interpolatedDailySma([jan3close, jan4pre, jan4mid, jan4close, jan4after, jan5mid, jan5last], daily, 2);
    assert.equal(values[0], (10 + 30) / 2);
    assert.equal(values[3], (30 + 50) / 2);
    assert.ok(values[1]! > values[0]! && values[1]! < values[3]!);
    assert.ok(values[2]! > values[1]! && values[2]! < values[3]!);
    assert.ok(values[4]! > values[3]! && values[4]! < values[6]!);
    assert.ok(values[5]! > values[3]! && values[5]! < values[6]!);
  });

  it("pins the current session to yesterday's SMA and the latest bar's rolling value", () => {
    const values = interpolatedDailySma([jan4close, jan5mid, jan5last], daily, 2);
    assert.equal(values[0], (30 + 50) / 2);
    assert.equal(values[2], (50 + 70) / 2);
    assert.ok(values[1]! > values[0]! && values[1]! < values[2]!);
    const moved = interpolatedDailySma([jan4close, jan5mid, { ...jan5last, close: 90 }], daily, 2);
    assert.equal(moved[0], values[0]);
    assert.equal(moved[2], (50 + 90) / 2);
    assert.notEqual(moved[2], values[2]);
  });

  it("stays blank until a full window of daily closes exists", () => {
    const bar = { time: zonedUtcSeconds(2024, 1, 3, 10, 0), close: 16 };
    assert.deepEqual(interpolatedDailySma([bar], daily, 3), [null]);
    assert.deepEqual(interpolatedDailySma([jan5last], daily.slice(0, 1), 20), [null]);
  });
});

describe("interpolated weekly SMA", () => {
  const daily = [
    { time: "2024-01-01", close: 10 },
    { time: "2024-01-05", close: 12 },
    { time: "2024-01-08", close: 20 },
    { time: "2024-01-12", close: 30 },
    { time: "2024-01-15", close: 40 },
    { time: "2024-01-17", close: 44 },
    { time: "2024-01-19", close: 48 },
  ];

  it("lands on the true weekly SMA at a finished week and stays monotone across that week", () => {
    const weekClose = { time: "2024-01-12", close: 30 };
    const nextMid = { time: "2024-01-16", close: 36 };
    const nextClose = { time: "2024-01-19", close: 48 };
    const later = { time: "2024-01-22", close: 60 };
    const values = interpolatedWeeklySma([weekClose, nextMid, nextClose, later], daily, 2);
    assert.equal(values[0], (12 + 30) / 2);
    assert.equal(values[2], (30 + 48) / 2);
    assert.ok(values[1]! > values[0]! && values[1]! < values[2]!);
    assert.equal(values[3], (48 + 60) / 2);
  });

  it("uses the latest bar as the live end of the current week on an intraday chart", () => {
    const prevClose = { time: zonedUtcSeconds(2024, 1, 12, 15, 55), close: 30 };
    const mid = { time: zonedUtcSeconds(2024, 1, 16, 11, 0), close: 40 };
    const latest = { time: zonedUtcSeconds(2024, 1, 17, 15, 55), close: 44 };
    const values = interpolatedWeeklySma([prevClose, mid, latest], daily, 2);
    assert.equal(values[0], (12 + 30) / 2);
    assert.equal(values[2], (30 + 44) / 2);
    assert.ok(values[1]! > values[0]! && values[1]! < values[2]!);
  });

  it("shows nothing when fewer than period-1 weeks are complete", () => {
    const first = { time: "2024-01-03", close: 11 };
    assert.deepEqual(interpolatedWeeklySma([first], daily, 2), [null]);
    const intraday = { time: zonedUtcSeconds(2024, 1, 17, 11, 0), close: 44 };
    assert.deepEqual(interpolatedWeeklySma([intraday], daily, 200), [null]);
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
