import assert from "node:assert/strict";
import test from "node:test";

import {
  axisTickFromPlotValue,
  pctToGrowthIndex,
  pctToIndexedUsd,
  plotValueForScale,
  seriesHasNonPositive,
  transformDisplayValue,
  yAxisDomain,
} from "@/lib/performance/chartScale";

test("pct, indexed $10k, and $ value transforms stay on their own scales", () => {
  assert.equal(transformDisplayValue(12.5, 125_000, "pct"), 12.5);
  assert.equal(transformDisplayValue(12.5, 125_000, "indexed"), 11_250);
  assert.equal(transformDisplayValue(12.5, 125_000, "value"), 125_000);
  assert.equal(transformDisplayValue(null, 125_000, "pct"), null);
  assert.equal(transformDisplayValue(12.5, null, "value"), null);
  assert.equal(pctToIndexedUsd(-10), 9_000);
  assert.equal(pctToGrowthIndex(-10), 90);
});

test("log scale maps percent returns through a positive growth index", () => {
  assert.equal(plotValueForScale(-10, "pct", "log"), 90);
  assert.equal(plotValueForScale(-10, "pct", "linear"), -10);
  assert.equal(plotValueForScale(11_250, "indexed", "log"), 11_250);
  assert.equal(plotValueForScale(0, "value", "log"), null);
  assert.equal(axisTickFromPlotValue(90, "pct", "log"), -10);
  assert.equal(seriesHasNonPositive([-100, 5], "pct", "log"), true);
  assert.equal(seriesHasNonPositive([-10, 5], "pct", "log"), false);
});

test("auto-fit hugs visible data while zero-based includes the baseline", () => {
  const auto = yAxisDomain([4, 8], "auto", "pct", "linear", 100_000);
  assert.ok(Array.isArray(auto) && auto[0] !== "auto");
  assert.ok((auto as [number, number])[0] > 0);

  const zero = yAxisDomain([4, 8], "zero", "pct", "linear", 100_000);
  assert.ok((zero as [number, number])[0] <= 0);

  const indexed = yAxisDomain([10_400, 10_800], "zero", "indexed", "linear", 100_000);
  assert.ok((indexed as [number, number])[0] <= 10_000);

  const value = yAxisDomain([102_000, 108_000], "zero", "value", "linear", 100_000);
  assert.ok((value as [number, number])[0] <= 100_000);
});
