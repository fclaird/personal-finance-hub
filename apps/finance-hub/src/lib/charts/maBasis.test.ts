import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { zonedUtcSeconds } from "@/lib/charts/bars";
import { alignMaToChart, dailyMaByDate, weeklyMaByDate } from "@/lib/charts/maBasis";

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
