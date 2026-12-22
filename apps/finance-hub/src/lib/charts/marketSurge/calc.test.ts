import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  activePivot,
  atr21Percent,
  buyZoneBounds,
  marketSurgeUpDay,
  marketSurgeVolumeFlags,
  nonOverlappingPivots,
  pctOff52wHigh,
  earningsMarkerTimes,
  relativeStrengthSeries,
  rsReturnBadges,
  shouldShowRelativeStrength,
  swingPivots,
  volVs50dAvgPct,
  volumeSma50,
} from "@/lib/charts/marketSurge/calc";
import type { ChartCandle } from "@/lib/charts/types";

function bar(day: number, close: number, extra: Partial<ChartCandle> = {}): ChartCandle {
  const date = new Date(Date.UTC(2024, 0, 1 + day));
  const iso = date.toISOString().slice(0, 10);
  return {
    time: iso,
    open: extra.open ?? close,
    high: extra.high ?? close + 1,
    low: extra.low ?? close - 1,
    close,
    volume: extra.volume ?? 1_000_000,
  };
}

function series(count: number, closeAt: (i: number) => number, extra?: (i: number) => Partial<ChartCandle>): ChartCandle[] {
  return Array.from({ length: count }, (_, i) => bar(i, closeAt(i), extra?.(i)));
}

describe("MarketSurge header stats", () => {
  it("computes 21D ATR percent from Wilder ATR over the latest close", () => {
    const candles = series(40, (i) => 100 + (i % 3), (i) => ({ high: 102 + (i % 3), low: 98 + (i % 3), open: 100 }));
    const pct = atr21Percent(candles);
    assert.ok(pct != null);
    assert.ok(pct > 0);
    assert.equal(atr21Percent(candles.slice(0, 10)), null);
  });

  it("measures percent off the 52-week high from daily highs", () => {
    const candles = series(30, (i) => (i === 10 ? 120 : 100), (i) => ({ high: i === 10 ? 125 : 101, low: 99 }));
    const off = pctOff52wHigh(candles);
    assert.ok(off != null);
    assert.equal(Number(off.toFixed(4)), Number((((125 - 100) / 125) * 100).toFixed(4)));
  });

  it("compares the latest volume with the 50-day average", () => {
    const candles = series(50, () => 50, (i) => ({ volume: i === 49 ? 150 : 100 }));
    const avg = volumeSma50(candles);
    assert.equal(avg[49], (49 * 100 + 150) / 50);
    const vs = volVs50dAvgPct(candles);
    assert.ok(vs != null);
    assert.equal(Number(vs.toFixed(6)), Number((((150 / avg[49]!) - 1) * 100).toFixed(6)));
    assert.equal(volVs50dAvgPct(candles.slice(0, 20)), null);
  });
});

describe("MarketSurge volume coloring", () => {
  it("marks an up day when close is at or above the prior close", () => {
    assert.equal(marketSurgeUpDay({ open: 10, close: 11 }, 10.5), true);
    assert.equal(marketSurgeUpDay({ open: 12, close: 11 }, 10.5), true);
    assert.equal(marketSurgeUpDay({ open: 10, close: 10 }, 10.5), false);
    assert.equal(marketSurgeUpDay({ open: 10, close: 10 }, null), true);
    const flags = marketSurgeVolumeFlags([
      bar(0, 10, { open: 9 }),
      bar(1, 9, { open: 10 }),
      bar(2, 9, { open: 8 }),
    ]);
    assert.deepEqual(flags, [true, false, true]);
  });
});

describe("MarketSurge relative strength", () => {
  it("builds a Ticker/SPY ratio on shared dates and hides SPY itself", () => {
    const ticker = [bar(0, 100), bar(1, 110), bar(2, 121)];
    const spy = [bar(0, 50), bar(1, 50), bar(2, 55)];
    const rs = relativeStrengthSeries(ticker, spy);
    assert.deepEqual(
      rs.map((point) => Number(point.value.toFixed(4))),
      [2, 2.2, 2.2],
    );
    assert.equal(shouldShowRelativeStrength("NVDA", spy), true);
    assert.equal(shouldShowRelativeStrength("SPY", spy), false);
    assert.equal(shouldShowRelativeStrength("NVDA", []), false);
    assert.deepEqual(relativeStrengthSeries(ticker, []), []);
  });

  it("fills 3M 6M 12M RS return and ratio badges when history is long enough", () => {
    const ticker = series(260, (i) => 100 + i);
    const spy = series(260, () => 100);
    const badges = rsReturnBadges(ticker, spy);
    assert.equal(badges.length, 3);
    assert.equal(badges[0]!.window, "3M");
    assert.ok(badges[0]!.tickerReturn != null && badges[0]!.tickerReturn > 0);
    assert.equal(badges[0]!.spyReturn, 0);
    assert.ok(badges[0]!.excessReturn != null && badges[0]!.excessReturn > 0);
    assert.ok(badges[0]!.ratio != null && badges[0]!.ratio > 1);
    const short = rsReturnBadges(ticker.slice(0, 20), spy.slice(0, 20));
    assert.equal(short[0]!.ratio, null);
  });
});

describe("MarketSurge swings and buy zone", () => {
  it("detects local swing highs and lows and drops overlapping labels", () => {
    const closes = [10, 11, 12, 13, 18, 13, 12, 11, 8, 11, 12, 13, 14, 20, 14, 13, 12, 11, 10];
    const candles = closes.map((close, i) => bar(i, close, { high: close, low: close - 0.5, open: close }));
    const pivots = swingPivots(candles, 3);
    assert.ok(pivots.some((pivot) => pivot.kind === "high" && pivot.price === 18));
    assert.ok(pivots.some((pivot) => pivot.kind === "low" && pivot.price === 7.5));
    const kept = nonOverlappingPivots(
      [
        { index: 4, time: "2024-01-05", price: 18, kind: "high" },
        { index: 5, time: "2024-01-06", price: 19, kind: "high" },
        { index: 12, time: "2024-01-13", price: 8, kind: "low" },
      ],
      3,
    );
    assert.equal(kept.length, 2);
    assert.equal(kept[0]!.price, 19);
  });

  it("sets the +5% buy zone from the active pivot without inventing a price", () => {
    const zone = buyZoneBounds(100);
    assert.deepEqual(zone, { pivot: 100, low: 100, high: 105 });
    assert.equal(buyZoneBounds(0), null);
    const closes = [10, 11, 12, 13, 18, 13, 12, 11, 8, 11, 12, 13, 14, 20, 14, 13, 12, 11, 16];
    const candles = closes.map((close, i) => bar(i, close, { high: close, low: close - 0.5, open: close }));
    const active = activePivot(candles, 3);
    assert.ok(active);
    assert.equal(active.pivot, 20);
    assert.equal(active.low, 20);
    assert.equal(active.high, 21);
  });

  it("snaps an earnings date onto the nearest chart bar", () => {
    const times = ["2026-08-26", "2026-08-27", "2026-08-28"];
    assert.deepEqual(earningsMarkerTimes(times, ["2026-08-27", "2026-12-25"]), ["2026-08-27"]);
    assert.deepEqual(earningsMarkerTimes(times, ["2026-08-29"]), ["2026-08-28"]);
  });
});
