import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  PATTERN_MAX_RESULTS,
  PATTERN_MIN_SCORE,
  PATTERN_MIN_SCORE_CUP_HS,
  atrSwingPivots,
  detectChartPatterns,
  parseChartPatterns,
  patternMinScore,
  patternReadout,
  serializeChartPatterns,
} from "@/lib/charts/patterns";
import { cupHandleFixture, doubleFixture, headShouldersFixture } from "@/lib/charts/patternFixtures";
import type { ChartCandle } from "@/lib/charts/types";

function isoDay(day: number): string {
  return new Date(Date.UTC(2024, 0, 1 + day)).toISOString().slice(0, 10);
}

function candle(day: number, close: number, extra: Partial<ChartCandle> = {}): ChartCandle {
  const high = extra.high ?? close + 0.35;
  const low = extra.low ?? close - 0.35;
  return {
    time: extra.time ?? isoDay(day),
    open: extra.open ?? close,
    high: Math.max(high, close, extra.open ?? close),
    low: Math.min(low, close, extra.open ?? close),
    close,
    volume: extra.volume ?? 1_000_000,
  };
}

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function randomWalk(count: number, seed: number): ChartCandle[] {
  const rand = mulberry32(seed);
  let close = 100;
  const out: ChartCandle[] = [];
  for (let i = 0; i < count; i++) {
    close = Math.max(20, close + (rand() - 0.5) * 3.4);
    const wick = 0.4 + rand() * 1.1;
    out.push(candle(i, close, { high: close + wick, low: close - wick, volume: 800_000 + rand() * 600_000 }));
  }
  return out;
}

function choppySeries(count: number): ChartCandle[] {
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + Math.sin(i / 2.2) * 4.5 + Math.sin(i / 5.5) * 2.2;
    return candle(i, close, { high: close + 0.8, low: close - 0.8, volume: 900_000 + (i % 7) * 20_000 });
  });
}

function flatSeries(count: number): ChartCandle[] {
  return Array.from({ length: count }, (_, i) => candle(i, 50 + ((i % 3) - 1) * 0.05, { volume: 1_000_000 }));
}

describe("ATR swing pivots", () => {
  it("finds alternating highs and lows on a clean cup path", () => {
    const pivots = atrSwingPivots(cupHandleFixture());
    assert.ok(pivots.length >= 3);
    for (let i = 1; i < pivots.length; i++) {
      assert.notEqual(pivots[i]!.kind, pivots[i - 1]!.kind);
    }
  });
});

describe("cup and handle", () => {
  it("detects a forming cup with rim, handle low, and measured-move target", () => {
    const bars = cupHandleFixture();
    const found = detectChartPatterns(bars, "1d");
    assert.equal(found.length, 1);
    const pattern = found[0]!;
    assert.equal(pattern.kind, "cup-handle");
    assert.equal(pattern.status, "forming");
    assert.ok(pattern.score >= PATTERN_MIN_SCORE_CUP_HS);
    assert.equal(pattern.confidence, "high");
    const left = pattern.pivots[0]!;
    const cup = pattern.pivots[1]!;
    const handle = pattern.pivots[3]!;
    assert.ok(Math.abs(pattern.breakout - Math.max(left.price, pattern.pivots[2]!.price)) < 1.2);
    assert.ok(Math.abs(pattern.invalidation - handle.price) < 0.8);
    const depth = pattern.breakout - cup.price;
    assert.ok(Math.abs(pattern.target - (pattern.breakout + depth)) < 1.5);
    assert.ok(pattern.volumeNote);
    assert.match(patternReadout(pattern), /Cup & Handle · Forming · Target/);
  });

  it("marks a cup triggered after a rim close and keeps the same target geometry", () => {
    const found = detectChartPatterns(cupHandleFixture({ breakout: true }), "1d");
    assert.equal(found[0]?.kind, "cup-handle");
    assert.equal(found[0]?.status, "triggered");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE_CUP_HS);
  });

  it("detects a weekly cup using the shorter week-length gate", () => {
    const found = detectChartPatterns(cupHandleFixture({ weekly: true }), "1wk");
    assert.equal(found[0]?.kind, "cup-handle");
    assert.equal(found[0]?.interval, "1wk");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE_CUP_HS);
  });

  it("detects a cup whose left and right rims are separated by internal bounce pivots", () => {
    const bars = cupHandleFixture({ bounces: true });
    const pivots = atrSwingPivots(bars);
    const highs = pivots.filter((pivot) => pivot.kind === "high");
    assert.ok(highs.length >= 3, "bounce cup should print more than the two rim highs");
    const found = detectChartPatterns(bars, "1d");
    assert.equal(found[0]?.kind, "cup-handle");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE_CUP_HS);
    const left = found[0]!.pivots[0]!;
    const right = found[0]!.pivots[2]!;
    const between = pivots.filter((pivot) => pivot.index > left.index && pivot.index < right.index);
    assert.ok(between.length >= 2, "rim highs should not be adjacent ZigZag pivots");
  });

  it("accepts a high-beta cup with depth near 40% and a handle pullback under 20%", () => {
    const found = detectChartPatterns(cupHandleFixture({ depth: 40, handlePull: 18 }), "1d");
    assert.equal(found[0]?.kind, "cup-handle");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE_CUP_HS);
    const cup = found[0]!.pivots[1]!;
    const rim = found[0]!.breakout;
    assert.ok((rim - cup.price) / rim > 0.35);
    assert.ok((rim - cup.price) / rim <= 0.45);
  });
});

describe("head and shoulders", () => {
  it("detects a flat-neckline head and shoulders with a measured-move target", () => {
    const found = detectChartPatterns(headShouldersFixture(), "1d");
    assert.equal(found[0]?.kind, "head-shoulders");
    const pattern = found[0]!;
    assert.ok(pattern.score >= PATTERN_MIN_SCORE_CUP_HS);
    assert.equal(pattern.confidence, "high");
    assert.ok(Math.abs(pattern.neckline.slope) < 0.15);
    const head = pattern.pivots[2]!;
    const neck = (pattern.pivots[1]!.price + pattern.pivots[3]!.price) / 2;
    assert.ok(Math.abs(pattern.target - (pattern.breakout - (head.price - neck))) < 3);
    assert.ok(Math.abs(pattern.invalidation - pattern.pivots[4]!.price) < 0.02);
  });

  it("keeps a sloped neckline on head and shoulders", () => {
    const found = detectChartPatterns(headShouldersFixture({ sloped: true }), "1d");
    assert.equal(found[0]?.kind, "head-shoulders");
    assert.ok(Math.abs(found[0]!.neckline.slope) > 0.01);
    assert.ok(found[0]!.score >= PATTERN_MIN_SCORE_CUP_HS);
  });

  it("accepts head and shoulders with about 8% shoulder gap and a steeper neckline", () => {
    const found = detectChartPatterns(headShouldersFixture({ loose: true }), "1d");
    assert.equal(found[0]?.kind, "head-shoulders");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE_CUP_HS);
    const left = found[0]!.pivots[0]!;
    const right = found[0]!.pivots[4]!;
    const gap = Math.abs(left.price - right.price) / Math.max(left.price, right.price);
    assert.ok(gap > 0.055);
    assert.ok(gap <= 0.09);
  });

  it("detects inverse head and shoulders and a neckline break", () => {
    const forming = detectChartPatterns(headShouldersFixture({ inverse: true }), "1d");
    assert.equal(forming[0]?.kind, "inverse-head-shoulders");
    assert.equal(forming[0]?.status, "forming");
    const triggered = detectChartPatterns(headShouldersFixture({ inverse: true, breakout: true }), "1d");
    assert.equal(triggered[0]?.kind, "inverse-head-shoulders");
    assert.equal(triggered[0]?.status, "triggered");
    assert.ok((triggered[0]?.target ?? 0) > (triggered[0]?.breakout ?? 0));
  });
});

describe("double top and double bottom", () => {
  it("detects a double top with neckline, invalidation, and target", () => {
    const found = detectChartPatterns(doubleFixture(), "1d");
    assert.equal(found[0]?.kind, "double-top");
    const pattern = found[0]!;
    assert.ok(pattern.score >= PATTERN_MIN_SCORE);
    assert.ok(Math.abs(pattern.pivots[0]!.price - pattern.pivots[2]!.price) / pattern.pivots[0]!.price < 0.03);
    assert.equal(pattern.breakout, pattern.pivots[1]!.price);
    assert.ok(pattern.invalidation >= pattern.pivots[0]!.price - 0.5);
    const height = pattern.invalidation - pattern.breakout;
    assert.ok(Math.abs(pattern.target - (pattern.breakout - height)) < 2);
  });

  it("detects a double bottom cleanly", () => {
    const found = detectChartPatterns(doubleFixture({ bottom: true }), "1d");
    assert.equal(found[0]?.kind, "double-bottom");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE);
    assert.ok((found[0]?.target ?? 0) > (found[0]?.breakout ?? 0));
  });

  it("keeps a bearish double-top target percent negative after the measured move is reached", () => {
    const found = detectChartPatterns(doubleFixture({ reached: true }), "1d");
    assert.equal(found[0]?.kind, "double-top");
    const pattern = found[0]!;
    assert.equal(pattern.status, "triggered");
    assert.ok(pattern.targetPct < 0);
    assert.equal(pattern.targetReached, true);
    assert.match(patternReadout(pattern), /Double Top · Triggered · Target \$[0-9.]+ \(reached\)/);
    assert.doesNotMatch(patternReadout(pattern), /Target \+/);
  });

  it("marks a bullish double-bottom target reached without flipping the projected percent", () => {
    const found = detectChartPatterns(doubleFixture({ bottom: true, reached: true }), "1d");
    assert.equal(found[0]?.kind, "double-bottom");
    const pattern = found[0]!;
    assert.equal(pattern.status, "triggered");
    assert.ok(pattern.targetPct > 0);
    assert.equal(pattern.targetReached, true);
    assert.match(patternReadout(pattern), /Double Bottom · Triggered · Target \$[0-9.]+ \(reached\)/);
  });
});

describe("strict noise gate", () => {
  it("returns no patterns on flat, choppy, or random series", () => {
    assert.deepEqual(detectChartPatterns(flatSeries(180), "1d"), []);
    assert.deepEqual(detectChartPatterns(choppySeries(220), "1d"), []);
    for (const seed of [1, 7, 13, 29, 99, 1234, 2026]) {
      assert.deepEqual(detectChartPatterns(randomWalk(240, seed), "1d"), [], `seed ${seed}`);
    }
    assert.deepEqual(detectChartPatterns(randomWalk(80, 42), "1wk"), []);
  });

  it("never returns more than two patterns and drops scores under the high-confidence cutoff", () => {
    const mixed = cupHandleFixture({ breakout: true }).concat(
      doubleFixture({ breakout: true }).map((bar, i) => ({ ...bar, time: isoDay(400 + i) })),
    );
    const found = detectChartPatterns(mixed, "1d");
    assert.ok(found.length <= PATTERN_MAX_RESULTS);
    for (const pattern of found) {
      assert.ok(pattern.score >= patternMinScore(pattern.kind));
      assert.equal(pattern.confidence, "high");
    }
    for (let i = 0; i < found.length; i++) {
      for (let j = i + 1; j < found.length; j++) {
        const a = found[i]!;
        const b = found[j]!;
        const overlap = Math.min(a.endIndex, b.endIndex) - Math.max(a.startIndex, b.startIndex);
        assert.ok(overlap < 0, "kept patterns must not overlap");
      }
    }
  });

  it("ignores intraday intervals", () => {
    assert.deepEqual(detectChartPatterns(cupHandleFixture(), "60m"), []);
    assert.deepEqual(detectChartPatterns(cupHandleFixture(), "1mo"), []);
  });
});

describe("serializable pattern model", () => {
  it("round-trips a detected pattern through JSON and drops a low score", () => {
    const found = detectChartPatterns(cupHandleFixture(), "1d");
    const encoded = serializeChartPatterns(found);
    const restored = parseChartPatterns(JSON.parse(JSON.stringify(encoded)));
    assert.equal(restored.length, found.length);
    assert.equal(restored[0]?.kind, found[0]?.kind);
    assert.equal(restored[0]?.target, found[0]?.target);
    assert.deepEqual(parseChartPatterns([{ ...found[0], score: 0.5, confidence: "low" }]), []);
  });
});
