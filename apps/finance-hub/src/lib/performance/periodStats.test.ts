import assert from "node:assert/strict";
import test from "node:test";

import { computePeriodSummaryStats, drawdownSeries } from "@/lib/performance/periodStats";
import type { PerformanceSeriesPoint } from "@/lib/performance/timeframeReturns";

function point(date: string, rawValue: number, spyPct: number): PerformanceSeriesPoint {
  return {
    date,
    portfolioPct: (rawValue / 100 - 1) * 100,
    rawValue,
    benchmarks: { spy: spyPct },
  };
}

test("period stats come from the window path and leave TWR/MWR blank", () => {
  const slice = [
    point("2026-01-02", 100, 0),
    point("2026-01-05", 110, 4),
    point("2026-01-06", 99, 3),
    point("2026-01-07", 108, 5),
  ];
  const stats = computePeriodSummaryStats(slice, "spy");
  assert.equal(stats.twrPct, null);
  assert.equal(stats.mwrPct, null);
  assert.equal(stats.dollarGain, 8);
  assert.ok(stats.periodReturnPct != null && Math.abs(stats.periodReturnPct - 8) < 1e-9);
  assert.ok(stats.maxDrawdownPct != null && stats.maxDrawdownPct < 0);
  assert.ok(stats.bestDayPct != null && stats.bestDayPct > 0);
  assert.ok(stats.worstDayPct != null && stats.worstDayPct < 0);
  assert.ok(stats.winRatePct != null && stats.winRatePct > 0);
  assert.ok(stats.volatilityPct != null);
  assert.ok(stats.beta != null);
});

test("drawdown series is zero at a new peak and negative after a drop", () => {
  const path = drawdownSeries([
    point("2026-01-02", 100, 0),
    point("2026-01-05", 110, 4),
    point("2026-01-06", 99, 3),
  ]);
  assert.equal(path[0]!.drawdownPct, 0);
  assert.equal(path[1]!.drawdownPct, 0);
  assert.ok(path[2]!.drawdownPct < 0);
});
