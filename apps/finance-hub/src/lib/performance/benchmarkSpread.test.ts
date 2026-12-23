import assert from "node:assert/strict";
import test from "node:test";

import {
  alphaSpreadPct,
  attach6040Series,
  blend6040Pct,
  windowBenchmarkReturnPct,
} from "@/lib/performance/benchmarkSpread";

test("60/40 buy-and-hold blend uses SPY and AGG window levels", () => {
  const blend = blend6040Pct(10, 0);
  assert.ok(blend != null && Math.abs(blend - 6) < 1e-9);
  assert.equal(blend6040Pct(10, null), null);
  const series = attach6040Series([0, 10], [0, 0]);
  assert.equal(series[0], 0);
  assert.ok(series[1] != null && Math.abs(series[1] - 6) < 1e-9);
});

test("alpha spread is portfolio minus benchmark in percent points", () => {
  assert.equal(alphaSpreadPct(8.5, 6), 2.5);
  assert.equal(alphaSpreadPct(8.5, null), null);
  assert.equal(alphaSpreadPct(null, 6), null);
});

test("window benchmark return rebases a cumulative series to the window start", () => {
  const ret = windowBenchmarkReturnPct(10, 21);
  assert.ok(ret != null && Math.abs(ret - 10) < 1e-9);
  assert.equal(windowBenchmarkReturnPct(null, 21), null);
});
