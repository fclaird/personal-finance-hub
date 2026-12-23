import assert from "node:assert/strict";
import test from "node:test";

import {
  allRangeReturns,
  historyCoversRange,
  rangeReturnPct,
  rebaseWindowSeries,
  sliceSeriesForRange,
  type PerformanceSeriesPoint,
} from "@/lib/performance/timeframeReturns";

function point(date: string, rawValue: number, spy: number | null = null): PerformanceSeriesPoint {
  return {
    date,
    portfolioPct: (rawValue / 100_000 - 1) * 100,
    rawValue,
    benchmarks: { spy },
  };
}

const SHORT: PerformanceSeriesPoint[] = [
  point("2026-11-03", 100_000, 0),
  point("2026-11-04", 101_000, 1),
  point("2026-11-05", 102_000, 1.5),
  point("2026-11-06", 101_500, 1.2),
];

const LONG: PerformanceSeriesPoint[] = [
  point("2024-12-31", 80_000, 0),
  point("2025-01-02", 81_000, 1),
  point("2025-06-02", 90_000, 8),
  point("2025-12-31", 96_000, 12),
  point("2026-01-02", 97_000, 13),
  point("2026-06-01", 110_000, 20),
  point("2026-11-06", 120_000, 25),
];

test("1D uses the last two sessions and All uses the full tracked path", () => {
  assert.equal(rangeReturnPct(SHORT, "1D"),  ((101_500 / 102_000) - 1) * 100);
  assert.ok(Math.abs((rangeReturnPct(SHORT, "All") ?? 0) - 1.5) < 1e-9);
  assert.equal(sliceSeriesForRange(SHORT, "1D").length, 2);
});

test("uncovered windows return null instead of a shortened fabricated return", () => {
  assert.equal(historyCoversRange(SHORT, "5D"), false);
  assert.equal(rangeReturnPct(SHORT, "5D"), null);
  assert.equal(rangeReturnPct(SHORT, "1Y"), null);
  assert.equal(rangeReturnPct(SHORT, "YTD"), null);
  assert.equal(rangeReturnPct(SHORT, "5Y"), null);
  const cards = allRangeReturns(SHORT);
  assert.equal(cards["1M"], null);
  assert.ok(cards["1D"] != null);
  assert.ok(cards.All != null);
});

test("YTD and 1Y require a print on or before the window start", () => {
  assert.equal(historyCoversRange(LONG, "YTD", "2026-11-06"), true);
  assert.equal(historyCoversRange(LONG, "1Y", "2026-11-06"), true);
  const ytd = rangeReturnPct(LONG, "YTD", "2026-11-06");
  assert.ok(ytd != null && Math.abs(ytd - ((120_000 / 96_000) - 1) * 100) < 1e-9);
});

test("rebaseWindowSeries zeros the first print of the selected window", () => {
  const slice = sliceSeriesForRange(LONG, "YTD", "2026-11-06");
  const rebased = rebaseWindowSeries(slice);
  assert.equal(rebased[0]!.portfolioPct, 0);
  assert.equal(rebased[0]!.benchmarks.spy, 0);
  const last = rebased[rebased.length - 1]!;
  assert.ok(Math.abs(last.portfolioPct - ((120_000 / 96_000) - 1) * 100) < 1e-9);
});
