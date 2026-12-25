import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  clipBlurb,
  formatAlpha,
  formatPerfPct,
  perfAlpha,
  perfSvgPaths,
  relativeNewsTime,
  sortBookMovers,
  vsAvgCostPct,
  week52Position,
} from "./briefView";

describe("phone brief helpers", () => {
  it("formats period returns and SPY alpha", () => {
    assert.equal(formatPerfPct(1.234), "+1.23%");
    assert.equal(formatPerfPct(-0.5), "-0.50%");
    assert.equal(formatPerfPct(null), "—");
    assert.equal(perfAlpha(1.5, 0.4), 1.1);
    assert.equal(formatAlpha(1.1), "+1.10 vs SPY");
    assert.equal(perfAlpha(1.5, null), null);
  });

  it("builds an SVG path with a zero line and SPY overlay", () => {
    const geom = perfSvgPaths(
      [
        { t: "2026-12-01T20:00:00.000Z", pct: 0, spyPct: 0 },
        { t: "2026-12-02T20:00:00.000Z", pct: 1.2, spyPct: 0.4 },
        { t: "2026-12-03T20:00:00.000Z", pct: -0.5, spyPct: 0.1 },
      ],
      320,
      160,
    );
    assert.ok(geom);
    assert.match(geom!.line, /^M/);
    assert.match(geom!.area, /Z$/);
    assert.ok(geom!.spy);
    assert.equal(geom!.endLabel, "-0.50%");
    assert.ok(geom!.zeroY > 0 && geom!.zeroY < 160);
    assert.equal(perfSvgPaths([]), null);
  });

  it("sorts book movers by absolute day change and keeps size buckets", () => {
    const movers = sortBookMovers(
      [
        { symbol: "AAA", bucket: ">15%", lines: [] },
        { symbol: "BBB", bucket: "2-5%", lines: [] },
        { symbol: "CCC", bucket: "<2%", lines: [] },
      ],
      {
        AAA: {
          mark: 10,
          last: 10,
          close: 10,
          change: 0,
          changePercent: 0.01,
          extendedPrice: null,
          updatedAt: "2026-12-09T15:00:00.000Z",
        },
        BBB: {
          mark: 10,
          last: 10,
          close: 10,
          change: 0,
          changePercent: -0.04,
          extendedPrice: null,
          updatedAt: "2026-12-09T15:00:00.000Z",
        },
        CCC: {
          mark: 10,
          last: 10,
          close: 10,
          change: 0,
          changePercent: 0.02,
          extendedPrice: null,
          updatedAt: "2026-12-09T15:00:00.000Z",
        },
      },
    );
    assert.deepEqual(
      movers.map((row) => row.symbol),
      ["BBB", "CCC", "AAA"],
    );
    assert.equal(movers[0]?.bucket, "2-5%");
    assert.equal(movers[0]?.changePct, -4);
  });

  it("clips a long blurb, places price in the 52-week range, and measures vs average cost", () => {
    const clipped = clipBlurb("One. Two. Three. Four. Five.");
    assert.equal(clipped.long, true);
    assert.equal(clipped.short, "One. Two. Three. Four.");
    assert.equal(week52Position(15, 10, 20), 0.5);
    assert.equal(vsAvgCostPct(110, 100), 10);
    assert.equal(relativeNewsTime("2026-12-09T14:00:00.000Z", Date.parse("2026-12-09T15:00:00.000Z")), "1h");
  });
});
