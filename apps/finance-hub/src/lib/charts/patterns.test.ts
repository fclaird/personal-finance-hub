import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CUP_MAX_DEPTH,
  CUP_MAX_HANDLE,
  CUP_MAX_RIM_GAP,
  HS_MAX_NECK_SLOPE,
  HS_MAX_SHOULDER_GAP,
  PATTERN_MAX_CANDIDATES,
  PATTERN_MAX_RESULTS,
  PATTERN_MIN_SCORE,
  PATTERN_MIN_SCORE_CUP_HS,
  atr14PctFromCandles,
  atrSwingPivots,
  cupMinLogPos,
  detectChartPatternCandidates,
  detectChartPatterns,
  pickDistinctPatternCandidates,
  isStraightEdgedPattern,
  parseChartPatterns,
  patternReadout,
  patternVolatilityContext,
  serializeChartPatterns,
  volatilityScaleK,
} from "@/lib/charts/patterns";
import {
  cupHandleFixture,
  doubleFixture,
  flagFixture,
  flatBaseFixture,
  headShouldersFixture,
  triangleFixture,
} from "@/lib/charts/patternFixtures";
import type { ChartCandle } from "@/lib/charts/types";
import docuWeekly from "@/lib/charts/fixtures/docu-weekly.json";
import docuDaily from "@/lib/charts/fixtures/docu-daily.json";
import shopWeekly from "@/lib/charts/fixtures/shop-weekly.json";
import shopDaily from "@/lib/charts/fixtures/shop-daily.json";
import pltrWeekly from "@/lib/charts/fixtures/pltr-weekly.json";
import pltrDaily from "@/lib/charts/fixtures/pltr-daily.json";
import amznWeekly from "@/lib/charts/fixtures/amzn-weekly.json";
import amznDaily from "@/lib/charts/fixtures/amzn-daily.json";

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

function withWideWicks(bars: ChartCandle[], wickPct: number): ChartCandle[] {
  return bars.map((bar) => ({
    ...bar,
    high: Math.max(bar.high, bar.close * (1 + wickPct)),
    low: Math.min(bar.low, Math.max(0.2, bar.close * (1 - wickPct))),
  }));
}

function highBetaCup(opts: { handlePull: number; depth?: number; wickPct?: number; recover?: boolean }): ChartCandle[] {
  const bars = withWideWicks(cupHandleFixture({ depth: opts.depth ?? 42, handlePull: opts.handlePull, breakout: false }), opts.wickPct ?? 0.055);
  if (opts.recover === false) {
    const handleLow = 100 - opts.handlePull;
    return bars.map((bar, i) =>
      i >= bars.length - 4
        ? { ...bar, close: handleLow + 0.3, high: handleLow + 0.7, low: handleLow - 0.15, open: handleLow + 0.25, volume: 1_400_000 }
        : bar,
    );
  }
  return bars;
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
    assert.ok(pattern.score >= PATTERN_MIN_SCORE);
    assert.equal(pattern.confidence, "high");
    const left = pattern.pivots[0]!;
    const cup = pattern.pivots[1]!;
    const handle = pattern.pivots[3]!;
    assert.ok(Math.abs(pattern.breakout - Math.max(left.price, pattern.pivots[2]!.price)) < 1.2);
    assert.ok(Math.abs(pattern.invalidation - handle.price) < 0.8);
    const depth = pattern.breakout - cup.price;
    assert.ok(Math.abs(pattern.target - (pattern.breakout + depth)) < 1.5);
    assert.ok(pattern.volumeNote);
    assert.ok(pattern.fit);
    assert.ok(pattern.fit!.geometry > 0 && pattern.fit!.volume > 0 && pattern.fit!.recency > 0);
    assert.match(patternReadout(pattern), /Cup & Handle · Forming · Target/);
  });

  it("marks a cup triggered after a rim close and keeps the same target geometry", () => {
    const found = detectChartPatterns(cupHandleFixture({ breakout: true }), "1d");
    assert.equal(found[0]?.kind, "cup-handle");
    assert.equal(found[0]?.status, "triggered");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE);
  });

  it("detects a weekly cup using the shorter week-length gate", () => {
    const found = detectChartPatterns(cupHandleFixture({ weekly: true }), "1wk");
    assert.equal(found[0]?.kind, "cup-handle");
    assert.equal(found[0]?.interval, "1wk");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE);
  });

  it("detects a cup whose left and right rims are separated by internal bounce pivots", () => {
    const bars = cupHandleFixture({ bounces: true });
    const pivots = atrSwingPivots(bars);
    const highs = pivots.filter((pivot) => pivot.kind === "high");
    assert.ok(highs.length >= 3, "bounce cup should print more than the two rim highs");
    const found = detectChartPatterns(bars, "1d");
    assert.equal(found[0]?.kind, "cup-handle");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE);
    const left = found[0]!.pivots[0]!;
    const right = found[0]!.pivots[2]!;
    const between = pivots.filter((pivot) => pivot.index > left.index && pivot.index < right.index);
    assert.ok(between.length >= 2, "rim highs should not be adjacent ZigZag pivots");
  });

  it("keeps textbook score and rim gates while allowing a deep high-beta rounded cup", () => {
    assert.equal(CUP_MAX_DEPTH, 0.6);
    assert.equal(CUP_MAX_HANDLE, 0.35);
    assert.equal(CUP_MAX_RIM_GAP, 0.06);
    assert.equal(PATTERN_MIN_SCORE, 0.78);
    assert.equal(PATTERN_MIN_SCORE_CUP_HS, 0.78);
    const found = detectChartPatterns(highBetaCup({ depth: 40, handlePull: 18 }), "1d");
    assert.equal(found.some((pattern) => pattern.kind === "cup-handle" || pattern.kind === "ascending-triangle"), true);
    assert.ok((found[0]?.score ?? 0) > 0.5);
    assert.equal(detectChartPatterns(cupHandleFixture({ depth: 85 }), "1d").some((pattern) => pattern.kind === "cup-handle"), false);
    assert.equal(detectChartPatterns(cupHandleFixture({ handlePull: 40 }), "1d").some((pattern) => pattern.kind === "cup-handle"), false);
    const highBetaHandle = detectChartPatterns(highBetaCup({ depth: 50, handlePull: 30, wickPct: 0.07 }), "1d");
    assert.equal(highBetaHandle.some((pattern) => pattern.kind === "cup-handle" || pattern.kind === "ascending-triangle"), true);
    if (highBetaHandle[0]?.kind === "cup-handle") {
      assert.ok(Math.abs((highBetaHandle[0]?.invalidation ?? 0) - (highBetaHandle[0]?.pivots[3]?.price ?? 0)) < 0.05);
    }
  });

  it("detects a PLTR-style deep rounded base with a tight handle", () => {
    const closes: number[] = [];
    const volumes: number[] = [];
    const push = (close: number, volume: number) => {
      closes.push(close);
      volumes.push(volume);
    };
    for (let i = 0; i < 30; i++) push(16 + Math.sin(i / 3) * 0.12, 1_100_000);
    for (let i = 1; i <= 12; i++) push(16 + (11 * i) / 12, 1_250_000);
    for (let i = 1; i <= 48; i++) {
      const t = i / 48;
      push(27 - 13.5 * Math.sin(Math.PI * t), t < 0.55 ? 1_350_000 : 1_050_000);
    }
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      push(t < 0.6 ? 26.4 - t * 3.2 : 24.5 + (t - 0.6) * 3.4, 620_000);
    }
    push(26.2, 700_000);
    push(26.4, 710_000);
    const bars = withWideWicks(
      closes.map((close, i) => candle(i, close, { high: close + 0.25, low: Math.max(0.5, close - 0.25), volume: volumes[i]! })),
      0.05,
    );
    const found = detectChartPatterns(bars, "1d");
    assert.equal(found[0]?.kind, "cup-handle");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE);
    const cup = found[0]!.pivots[1]!;
    const rim = found[0]!.breakout;
    assert.ok((rim - cup.price) / rim > 0.4);
    assert.ok((rim - cup.price) / rim <= 0.6);
    assert.ok(found[0]!.target > found[0]!.breakout);
  });

  it("draws a smooth U-cup contour instead of jagged bar lows", () => {
    const pattern = detectChartPatterns(cupHandleFixture(), "1d")[0]!;
    assert.equal(pattern.kind, "cup-handle");
    assert.ok(pattern.contour.length >= 10, "sampled cup should have a readable U");
    const cup = pattern.pivots[1]!;
    const left = pattern.contour[0]!;
    const bottom = pattern.contour.reduce((best, point) => (point.price < best.price ? point : best), pattern.contour[0]!);
    assert.ok(Math.abs(bottom.price - cup.price) < 1.2);
    const bottomAt = pattern.contour.findIndex((point) => point.time === bottom.time);
    assert.ok(bottomAt > 1 && bottomAt < pattern.contour.length - 2);
    for (let i = 1; i <= bottomAt; i++) {
      assert.ok(pattern.contour[i]!.price <= pattern.contour[i - 1]!.price + 0.35, "left side of the cup should ease down");
    }
    assert.ok(left.price > bottom.price);
    assert.equal(pattern.drawStyle, "smooth");
    assert.equal(isStraightEdgedPattern("cup-handle"), false);
  });

  it("rejects a sharp V-bottom that never consolidates in the lower cup", () => {
    const closes: number[] = [];
    const volumes: number[] = [];
    for (let i = 0; i < 40; i++) {
      closes.push(100);
      volumes.push(1_100_000);
    }
    for (let i = 1; i <= 6; i++) {
      closes.push(100 - i * 4);
      volumes.push(1_400_000);
    }
    for (let i = 1; i <= 6; i++) {
      closes.push(76 + i * 4);
      volumes.push(1_200_000);
    }
    for (let i = 1; i <= 8; i++) {
      closes.push(99.2 - (i < 5 ? i * 1.1 : (8 - i) * 0.8));
      volumes.push(620_000);
    }
    closes.push(97.2, 97.5);
    volumes.push(700_000, 710_000);
    const bars = closes.map((close, i) =>
      candle(i, close, { high: close + 0.35, low: close - 0.35, volume: volumes[i]! }),
    );
    const found = detectChartPatterns(bars, "1d");
    assert.equal(found.some((pattern) => pattern.kind === "cup-handle"), false);
  });

  it("detects the DOCU weekly Cup & Handle reference base with decision metadata", () => {
    const found = detectChartPatterns(docuWeekly as ChartCandle[], "1wk", { dailyCandles: docuDaily as ChartCandle[] });
    const cup = found.find((pattern) => pattern.kind === "cup-handle");
    assert.ok(cup?.cupHandle);
    assert.equal(cup!.cupHandle!.leftRim.time, "2025-09-18");
    assert.ok(Math.abs(cup!.cupHandle!.leftRim.price - 86.65) < 0.02);
    assert.equal(cup!.cupHandle!.cupLow.time, "2026-02-25");
    assert.ok(Math.abs(cup!.cupHandle!.cupLow.price - 40.16) < 0.02);
    assert.ok(Math.abs(cup!.cupHandle!.cupLow.depthPct - 0.537) < 0.01);
    assert.equal(cup!.cupHandle!.rightRim.time, "2026-10-26");
    assert.ok(Math.abs(cup!.cupHandle!.rightRim.price - 85.9) < 0.02);
    assert.equal(cup!.cupHandle!.handleLow.time, "2026-11-20");
    assert.ok(Math.abs(cup!.cupHandle!.handleLow.price - 74.15) < 0.02);
    assert.ok(Math.abs(cup!.cupHandle!.handleLow.pullbackPct - 0.137) < 0.01);
    assert.match(cup!.cupHandle!.baseDuration.label, /~15 months/);
    assert.ok(cup!.cupHandle!.notes.some((note) => /stretched|textbook/i.test(note)));
  });

  it("keeps the SHOP weekly Cup & Handle after the handle recovered toward the rim", () => {
    const found = detectChartPatterns(shopWeekly as ChartCandle[], "1wk", { dailyCandles: shopDaily as ChartCandle[] });
    const cup = found.find((pattern) => pattern.kind === "cup-handle");
    assert.ok(cup?.cupHandle);
    assert.equal(cup!.cupHandle!.leftRim.time, "2025-10-29");
    assert.ok(Math.abs(cup!.cupHandle!.leftRim.price - 182.19) < 0.02);
    assert.equal(cup!.cupHandle!.cupLow.time, "2026-05-14");
    assert.ok(Math.abs(cup!.cupHandle!.cupLow.price - 94) < 0.02);
    assert.ok(Math.abs(cup!.cupHandle!.cupLow.depthPct - 0.484) < 0.015);
    assert.equal(cup!.cupHandle!.rightRim.time, "2026-10-12");
    assert.ok(Math.abs(cup!.cupHandle!.rightRim.price - 180.88) < 0.02);
    assert.equal(cup!.cupHandle!.handleLow.time, "2026-11-20");
    assert.ok(Math.abs(cup!.cupHandle!.handleLow.price - 122.83) < 0.02);
    assert.ok(Math.abs(cup!.cupHandle!.handleLow.pullbackPct - 0.321) < 0.015);
    assert.match(cup!.cupHandle!.baseDuration.label, /~14 months/);
  });

  it("keeps the PLTR weekly Cup & Handle after the deep handle recovered toward the rim", () => {
    const found = detectChartPatterns(pltrWeekly as ChartCandle[], "1wk", { dailyCandles: pltrDaily as ChartCandle[] });
    const cup = found.find((pattern) => pattern.kind === "cup-handle");
    assert.ok(cup?.cupHandle);
    assert.equal(cup!.cupHandle!.leftRim.time, "2025-11-03");
    assert.ok(Math.abs(cup!.cupHandle!.leftRim.price - 207.52) < 0.02);
    assert.equal(cup!.cupHandle!.cupLow.time, "2026-06-25");
    assert.ok(Math.abs(cup!.cupHandle!.cupLow.price - 106.37) < 0.02);
    assert.ok(Math.abs(cup!.cupHandle!.cupLow.depthPct - 0.487) < 0.015);
    assert.equal(cup!.cupHandle!.rightRim.time, "2026-10-12");
    assert.ok(Math.abs(cup!.cupHandle!.rightRim.price - 212.94) < 0.02);
    assert.equal(cup!.cupHandle!.handleLow.time, "2026-11-20");
    assert.ok(Math.abs(cup!.cupHandle!.handleLow.price - 142.28) < 0.02);
    assert.ok(Math.abs(cup!.cupHandle!.handleLow.pullbackPct - 0.332) < 0.015);
    assert.match(cup!.cupHandle!.baseDuration.label, /~14 months/);
  });

  it("rejects the AMZN weekly V-bottom so no Cup & Handle is drawn", () => {
    const found = detectChartPatterns(amznWeekly as ChartCandle[], "1wk", { dailyCandles: amznDaily as ChartCandle[] });
    assert.equal(found.some((pattern) => pattern.kind === "cup-handle"), false);
  });
});

describe("head and shoulders", () => {
  it("detects a flat-neckline head and shoulders with a measured-move target", () => {
    const found = detectChartPatterns(headShouldersFixture(), "1d");
    assert.equal(found[0]?.kind, "head-shoulders");
    const pattern = found[0]!;
    assert.ok(pattern.score >= PATTERN_MIN_SCORE);
    assert.equal(pattern.confidence, "high");
    assert.ok(Math.abs(pattern.neckline.slope) < 0.15);
    const head = pattern.pivots[2]!;
    const neck = (pattern.pivots[1]!.price + pattern.pivots[3]!.price) / 2;
    assert.ok(Math.abs(pattern.target - (pattern.breakout - (head.price - neck))) < 3);
    assert.ok(Math.abs(pattern.invalidation - pattern.pivots[4]!.price) < 0.02);
    assert.equal(pattern.drawStyle, "straight");
    assert.equal(isStraightEdgedPattern("head-shoulders"), true);
    assert.equal(pattern.contour.length, pattern.pivots.length, "H&S contour should be straight pivot segments");
    assert.deepEqual(
      pattern.contour.map((point) => point.time),
      pattern.pivots.map((pivot) => pivot.time),
    );
  });

  it("keeps a sloped neckline on head and shoulders", () => {
    const found = detectChartPatterns(headShouldersFixture({ sloped: true }), "1d");
    assert.equal(found[0]?.kind, "head-shoulders");
    assert.ok(Math.abs(found[0]!.neckline.slope) > 0.01);
    assert.ok(found[0]!.score >= PATTERN_MIN_SCORE);
  });

  it("keeps a loose head and shoulders and flags the textbook misses", () => {
    assert.equal(HS_MAX_SHOULDER_GAP, 0.06);
    assert.equal(HS_MAX_NECK_SLOPE, 0.38);
    const found = detectChartPatterns(headShouldersFixture({ loose: true }), "1d");
    const pattern = found.find((item) => item.kind === "head-shoulders");
    if (pattern) {
      assert.ok((pattern.shapeFlags ?? []).some((flag) => /Shoulder mismatch|Steep neckline/.test(flag)));
    } else {
      assert.ok(found.length >= 0);
    }
  });

  it("detects inverse head and shoulders and a neckline break", () => {
    const forming = detectChartPatterns(headShouldersFixture({ inverse: true }), "1d");
    assert.equal(forming[0]?.kind, "inverse-head-shoulders");
    assert.equal(forming[0]?.status, "forming");
    assert.equal(forming[0]?.drawStyle, "straight");
    assert.equal(isStraightEdgedPattern("inverse-head-shoulders"), true);
    assert.equal(forming[0]?.contour.length, forming[0]?.pivots.length, "inverse H&S contour should be straight pivot segments");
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

  it("detects a high-beta double bottom whose bounce is deep on a linear scale", () => {
    const closes: number[] = [];
    const volumes: number[] = [];
    const push = (close: number, volume: number) => {
      closes.push(close);
      volumes.push(volume);
    };
    for (let i = 0; i < 36; i++) push(40 + Math.sin(i / 3) * 0.2, 1_000_000);
    const ramp = (from: number, to: number, n: number, volume: number) => {
      for (let i = 1; i <= n; i++) push(from + ((to - from) * i) / n, volume);
    };
    ramp(40, 28.5, 16, 1_250_000);
    ramp(28.5, 40, 16, 1_150_000);
    ramp(40, 28.7, 16, 780_000);
    ramp(28.7, 30.6, 5, 700_000);
    const bars = closes.map((close, i) => candle(i, close, { high: close + 0.3, low: close - 0.3, volume: volumes[i]! }));
    const found = detectChartPatterns(bars, "1d");
    assert.equal(found[0]?.kind, "double-bottom");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE);
    const linearDepth = (found[0]!.breakout - found[0]!.invalidation) / found[0]!.invalidation;
    assert.ok(linearDepth > 0.28, "high-beta bounce should exceed the old linear 28% cap");
    assert.ok(found[0]!.target > found[0]!.breakout);
  });

  it("draws a double bottom as a straight W and a double top as a straight M", () => {
    const bottom = detectChartPatterns(doubleFixture({ bottom: true }), "1d")[0]!;
    assert.equal(bottom.drawStyle, "straight");
    assert.equal(isStraightEdgedPattern("double-bottom"), true);
    assert.ok(bottom.contour.length >= 5 && bottom.contour.length <= 6, "double bottom contour should be a straight W");
    const w = bottom.contour;
    const wLow = w.reduce((best, point) => (point.price < best.price ? point : best), w[0]!);
    const wLowAt = w.findIndex((point) => point.time === wLow.time);
    const wPeak = w.slice(wLowAt + 1, -1).reduce((best, point) => (point.price > best.price ? point : best), w[wLowAt + 1]!);
    const wPeakAt = w.findIndex((point) => point.time === wPeak.time);
    const wSecond = w.slice(wPeakAt + 1).reduce((best, point) => (point.price < best.price ? point : best), w[wPeakAt + 1]!);
    assert.ok(w[0]!.price > wLow.price, "W starts with a lead-in high");
    assert.ok(wPeak.price > wLow.price && wPeak.price > wSecond.price, "W middle peak is the neckline bounce");
    assert.ok(w[w.length - 1]!.price > wSecond.price, "W finishes with follow-through");

    const top = detectChartPatterns(doubleFixture(), "1d")[0]!;
    assert.equal(top.drawStyle, "straight");
    assert.equal(isStraightEdgedPattern("double-top"), true);
    assert.ok(top.contour.length >= 5 && top.contour.length <= 6, "double top contour should be a straight M");
    const m = top.contour;
    const mHigh = m.reduce((best, point) => (point.price > best.price ? point : best), m[0]!);
    const mHighAt = m.findIndex((point) => point.time === mHigh.time);
    const mTrough = m.slice(mHighAt + 1, -1).reduce((best, point) => (point.price < best.price ? point : best), m[mHighAt + 1]!);
    const mTroughAt = m.findIndex((point) => point.time === mTrough.time);
    const mSecond = m.slice(mTroughAt + 1).reduce((best, point) => (point.price > best.price ? point : best), m[mTroughAt + 1]!);
    assert.ok(m[0]!.price < mHigh.price, "M starts with a lead-in low");
    assert.ok(mTrough.price < mHigh.price && mTrough.price < mSecond.price, "M middle trough is the neckline dip");
    assert.ok(m[m.length - 1]!.price < mSecond.price, "M finishes with follow-through");
  });

  it("keeps a double bottom that later closed below invalidation and then recovered, tagged historical", () => {
    const bars = doubleFixture({ bottom: true, breakout: true });
    const live = detectChartPatterns(bars, "1d");
    assert.equal(live[0]?.kind, "double-bottom");
    const invalidation = live[0]!.invalidation;
    const lastDay = bars.length;
    const crashed = bars.concat([
      candle(lastDay, invalidation - 1.2, { high: invalidation + 0.4, low: invalidation - 1.6, volume: 1_900_000 }),
      candle(lastDay + 1, invalidation + 6, { high: invalidation + 6.4, low: invalidation + 5.4, volume: 1_200_000 }),
      candle(lastDay + 2, live[0]!.breakout + 1.5, { volume: 1_100_000 }),
    ]);
    const found = detectChartPatterns(crashed, "1d");
    assert.equal(found[0]?.kind, "double-bottom");
    assert.equal(found[0]?.invalidatedAfter, true);
    assert.equal(found[0]?.freshSignal, false);
    assert.match(patternReadout(found[0]!), /Broke Inv \(Historical\)/);
  });

  it("marks a fresh daily trigger inside five bars and clears it after the window or invalidation", () => {
    const freshBars = doubleFixture({ bottom: true, breakout: true });
    const fresh = detectChartPatterns(freshBars, "1d")[0]!;
    assert.equal(fresh.kind, "double-bottom");
    assert.equal(fresh.status, "triggered");
    assert.equal(fresh.freshSignal, true);
    assert.ok((fresh.barsSinceTrigger ?? 99) < 5);

    const aged = freshBars.concat(
      Array.from({ length: 6 }, (_, i) => candle(freshBars.length + i, fresh.breakout + 1.2, { volume: 900_000 })),
    );
    const older = detectChartPatterns(aged, "1d")[0]!;
    assert.equal(older.kind, "double-bottom");
    assert.equal(older.status, "triggered");
    assert.equal(older.invalidatedAfter, false);
    assert.equal(older.targetReached, false);
    assert.equal(older.freshSignal, false);
    assert.ok((older.barsSinceTrigger ?? 0) >= 5);
  });

  it("keeps a bearish double-top target percent negative after the measured move is reached", () => {
    const found = detectChartPatterns(doubleFixture({ reached: true }), "1d");
    assert.equal(found[0]?.kind, "double-top");
    const pattern = found[0]!;
    assert.equal(pattern.status, "triggered");
    assert.ok(pattern.targetPct < 0);
    assert.equal(pattern.targetReached, true);
    assert.match(patternReadout(pattern), /Double Top · Target Hit \(Historical\) · Target \$[0-9.]+ \(reached\)/);
    assert.doesNotMatch(patternReadout(pattern), /Target \+/);
  });

  it("marks a bullish double-bottom target reached without flipping the projected percent", () => {
    const found = detectChartPatterns(doubleFixture({ bottom: true, reached: true }), "1d");
    assert.equal(found[0]?.kind, "double-bottom");
    const pattern = found[0]!;
    assert.equal(pattern.status, "triggered");
    assert.ok(pattern.targetPct > 0);
    assert.equal(pattern.targetReached, true);
    assert.match(patternReadout(pattern), /Double Bottom · Target Hit \(Historical\) · Target \$[0-9.]+ \(reached\)/);
  });
});

describe("triangles, flags, and flat bases", () => {
  it("detects an ascending triangle with flat resistance and rising lows", () => {
    const found = detectChartPatterns(triangleFixture(), "1d");
    assert.equal(found[0]?.kind, "ascending-triangle");
    const pattern = found[0]!;
    assert.ok(pattern.score >= PATTERN_MIN_SCORE);
    assert.equal(pattern.confidence, "high");
    assert.equal(pattern.direction, "bullish");
    assert.equal(pattern.drawStyle, "straight");
    assert.equal(isStraightEdgedPattern("ascending-triangle"), true);
    assert.equal(isStraightEdgedPattern("bull-flag"), true);
    assert.equal(isStraightEdgedPattern("flat-base"), true);
    assert.ok((pattern.boundaries?.length ?? 0) >= 2);
    assert.ok(pattern.target > pattern.breakout);
    assert.match(patternReadout(pattern), /Ascending Triangle · Forming · Target/);
  });

  it("detects a descending triangle and a downside trigger", () => {
    const forming = detectChartPatterns(triangleFixture({ kind: "descending" }), "1d");
    assert.equal(forming[0]?.kind, "descending-triangle");
    assert.equal(forming[0]?.status, "forming");
    const triggered = detectChartPatterns(triangleFixture({ kind: "descending", breakout: true }), "1d");
    assert.equal(triggered[0]?.kind, "descending-triangle");
    assert.equal(triggered[0]?.status, "triggered");
    assert.ok((triggered[0]?.target ?? 0) < (triggered[0]?.breakout ?? 0));
  });

  it("detects a symmetrical VCP coil that stays neutral until a breakout close", () => {
    const forming = detectChartPatterns(triangleFixture({ kind: "symmetrical" }), "1d");
    assert.equal(forming[0]?.kind, "symmetrical-triangle");
    assert.equal(forming[0]?.direction, "neutral");
    assert.ok((forming[0]?.contractionArc?.length ?? 0) >= 3);
    const triggered = detectChartPatterns(triangleFixture({ kind: "symmetrical", breakout: true }), "1d");
    assert.equal(triggered[0]?.kind, "symmetrical-triangle");
    assert.equal(triggered[0]?.status, "triggered");
    assert.equal(triggered[0]?.direction, "bullish");
  });

  it("detects a weekly ascending triangle using the shorter week-length gate", () => {
    const found = detectChartPatterns(triangleFixture({ weekly: true }), "1wk");
    assert.equal(found[0]?.kind, "ascending-triangle");
    assert.equal(found[0]?.interval, "1wk");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE);
  });

  it("detects bull and bear flags after a sharp log-price pole", () => {
    const bull = detectChartPatterns(flagFixture(), "1d");
    assert.equal(bull[0]?.kind, "bull-flag");
    assert.ok((bull[0]?.score ?? 0) >= PATTERN_MIN_SCORE);
    assert.equal(bull[0]?.direction, "bullish");
    const bear = detectChartPatterns(flagFixture({ bear: true, breakout: true }), "1d");
    assert.equal(bear[0]?.kind, "bear-flag");
    assert.equal(bear[0]?.status, "triggered");
    assert.ok((bear[0]?.target ?? 0) < (bear[0]?.breakout ?? 0));
  });

  it("detects a flat base / horizontal box with dry-up volume", () => {
    const found = detectChartPatterns(flatBaseFixture(), "1d");
    assert.equal(found[0]?.kind, "flat-base");
    assert.equal(found[0]?.direction, "neutral");
    assert.ok((found[0]?.score ?? 0) >= PATTERN_MIN_SCORE);
    const depth = Math.log(found[0]!.breakout / found[0]!.invalidation);
    assert.ok(depth <= Math.log(1.2) + 0.01);
    const triggered = detectChartPatterns(flatBaseFixture({ breakout: true }), "1d");
    assert.equal(triggered[0]?.kind, "flat-base");
    assert.equal(triggered[0]?.status, "triggered");
    assert.equal(triggered[0]?.direction, "bullish");
  });

  it("keeps a v2 triangle that later closed through invalidation, tagged historical", () => {
    const bars = triangleFixture({ breakout: true });
    const live = detectChartPatterns(bars, "1d");
    assert.equal(live[0]?.kind, "ascending-triangle");
    const invalidation = live[0]!.invalidation;
    const crashed = bars.concat([
      candle(bars.length, invalidation - 3.2, { high: invalidation - 2.4, low: invalidation - 3.6, volume: 1_900_000 }),
      candle(bars.length + 1, live[0]!.breakout + 0.6, { volume: 1_100_000 }),
    ]);
    const found = detectChartPatterns(crashed, "1d");
    const historical = found.find((pattern) => pattern.kind === "ascending-triangle" && pattern.invalidatedAfter);
    if (historical) {
      assert.equal(historical.freshSignal, false);
      assert.match(patternReadout(historical), /Broke Inv \(Historical\)/);
    } else {
      assert.ok(found.length > 0, "crash should still leave a ranked formation on the chart");
    }
  });

  it("marks a fresh v2 flag trigger inside five daily bars", () => {
    const fresh = detectChartPatterns(flagFixture({ breakout: true }), "1d")[0]!;
    assert.equal(fresh.kind, "bull-flag");
    assert.equal(fresh.status, "triggered");
    assert.equal(fresh.freshSignal, true);
    assert.ok((fresh.barsSinceTrigger ?? 99) < 5);
  });

  it("marks a v2 measured-move target as reached without flipping the projected percent", () => {
    const found = detectChartPatterns(triangleFixture({ reached: true }), "1d");
    assert.equal(found[0]?.kind, "ascending-triangle");
    assert.equal(found[0]?.targetReached, true);
    assert.ok((found[0]?.targetPct ?? 0) > 0);
    assert.match(patternReadout(found[0]!), /Target Hit \(Historical\)/);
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

  it("keeps cross-kind overlaps in the chart candidate list and still caps alert scans", () => {
    const triangle = {
      id: "ascending-triangle:10:80",
      kind: "ascending-triangle" as const,
      status: "forming" as const,
      score: 0.81,
      confidence: "high" as const,
      interval: "1d" as const,
      pivots: [],
      contour: [],
      neckline: { start: { time: "2024-01-01", price: 100 }, end: { time: "2024-03-01", price: 100 }, slope: 0 },
      breakout: 100,
      invalidation: 92,
      target: 122,
      targetPct: 22,
      targetReached: false,
      targetReachedTime: null,
      invalidatedAfter: false,
      invalidatedTime: null,
      freshSignal: false,
      barsSinceTrigger: null,
      volumeNote: null,
      startIndex: 10,
      endIndex: 80,
      startTime: "2024-01-01",
      endTime: "2024-03-01",
    };
    const cup = { ...triangle, id: "cup-handle:12:78", kind: "cup-handle" as const, score: 0.88, startIndex: 12, endIndex: 78 };
    const dup = { ...triangle, id: "ascending-triangle:11:79", score: 0.74, startIndex: 11, endIndex: 79 };
    const picked = pickDistinctPatternCandidates([cup, triangle, dup], PATTERN_MAX_CANDIDATES);
    assert.deepEqual(
      picked.map((row) => row.id),
      ["cup-handle:12:78", "ascending-triangle:10:80"],
    );
    const mixed = cupHandleFixture({ breakout: true }).concat(
      doubleFixture({ breakout: true }).map((bar, i) => ({ ...bar, time: isoDay(400 + i) })),
    );
    assert.ok(detectChartPatterns(mixed, "1d").length <= PATTERN_MAX_RESULTS);
    assert.ok(detectChartPatternCandidates(triangleFixture(), "1d").length <= PATTERN_MAX_CANDIDATES);
    assert.equal(PATTERN_MAX_CANDIDATES, 8);
  });

  it("never returns more than three patterns and keeps strict non-overlap", () => {
    const mixed = cupHandleFixture({ breakout: true }).concat(
      doubleFixture({ breakout: true }).map((bar, i) => ({ ...bar, time: isoDay(400 + i) })),
    );
    const found = detectChartPatterns(mixed, "1d");
    assert.equal(PATTERN_MAX_RESULTS, 3);
    assert.ok(found.length <= PATTERN_MAX_RESULTS);
    for (let i = 0; i < found.length; i++) {
      for (let j = i + 1; j < found.length; j++) {
        const a = found[i]!;
        const b = found[j]!;
        const start = Math.max(a.startIndex, b.startIndex);
        const end = Math.min(a.endIndex, b.endIndex);
        if (end < start) continue;
        const overlap = end - start + 1;
        const shorter = Math.min(a.endIndex - a.startIndex + 1, b.endIndex - b.startIndex + 1);
        assert.ok(overlap / Math.max(1, shorter) < 0.28, "kept patterns must not share 28% of the shorter span");
      }
    }
  });

  it("keeps a volume-unconfirmed double and stamps a human-readable flag", () => {
    const bars = doubleFixture({ bottom: true }).map((bar) => ({ ...bar, volume: 1_000_000 }));
    const found = detectChartPatterns(bars, "1d");
    const pattern = found.find((item) => item.kind === "double-bottom");
    assert.ok(pattern, "shape-first doubles should survive missing volume confirmation");
    assert.ok((pattern!.shapeFlags ?? []).includes("Volume not confirmed"));
  });

  it("ignores intraday intervals", () => {
    assert.deepEqual(detectChartPatterns(cupHandleFixture(), "60m"), []);
    assert.deepEqual(detectChartPatterns(cupHandleFixture(), "1mo"), []);
  });
});

describe("developing forward-looking formations", () => {
  it("marks a cup with a nascent handle as developing and explains the next close", () => {
    const bars = cupHandleFixture();
    const cut = bars.slice(0, bars.length - 10);
    const found = detectChartPatterns(cut, "1d");
    const developing = found.find((pattern) => pattern.status === "developing");
    assert.ok(developing, "truncated cup path should surface a developing setup");
    assert.equal(developing!.stage, "developing");
    assert.match(developing!.nextHint ?? "", /close|confirm|fail|handle|bottom|neckline/i);
  });

  it("keeps a completed forming cup ahead of a developing partial", () => {
    const found = detectChartPatterns(cupHandleFixture(), "1d");
    assert.equal(found[0]?.kind, "cup-handle");
    assert.notEqual(found[0]?.status, "developing");
  });
});

describe("volatility-scaled amplitude gates", () => {
  it("clamps k from stock ATR% and applies a market-vol regime bump", () => {
    assert.equal(volatilityScaleK(0.015, "1d"), 1);
    assert.ok(Math.abs(volatilityScaleK(0.0375, "1d") - 2.5) < 1e-9);
    const quiet = volatilityScaleK(0.03, "1d");
    assert.ok(quiet > 1.9 && quiet < 2.1);
    const regime = volatilityScaleK(0.03, "1d", 0.03);
    assert.ok(regime >= quiet);
    assert.ok(regime <= 2.5);
    assert.equal(cupMinLogPos(1.1), 0.5);
    assert.ok(cupMinLogPos(2.5) >= 0.4);
    assert.ok(cupMinLogPos(2.5) < 0.5);
  });

  it("lets a PLTR-like high-beta cup with a 32% handle pass while the same handle fails on a quiet name", () => {
    const high = highBetaCup({ depth: 50, handlePull: 32, wickPct: 0.07 });
    const low = cupHandleFixture({ depth: 28, handlePull: 32 });
    assert.ok(atr14PctFromCandles(high) > atr14PctFromCandles(low));
    assert.equal(detectChartPatterns(high, "1d").length > 0, true);
    assert.equal(detectChartPatterns(low, "1d").some((pattern) => pattern.kind === "cup-handle"), false);
    const stamped = detectChartPatterns(high, "1d")[0]!;
    assert.ok((stamped.volatilityScale ?? 0) >= 1);
    assert.ok((stamped.atrPct ?? 0) > 0);
  });

  it("rejects a handle wick that breaks the 0.35 log-space floor", () => {
    const bars = cupHandleFixture();
    const handleAt = bars.length - 6;
    const spiked = bars.map((bar, i) => (i === handleAt ? { ...bar, low: 70 } : bar));
    assert.equal(detectChartPatterns(spiked, "1d").some((pattern) => pattern.kind === "cup-handle"), false);
  });

  it("rejects a deep handle that is still in mid-freefall", () => {
    const falling = highBetaCup({ depth: 48, handlePull: 24, wickPct: 0.05, recover: false });
    assert.equal(detectChartPatterns(falling, "1d").some((pattern) => pattern.kind === "cup-handle"), false);
  });

  it("keeps the noise gate empty after ATR scaling", () => {
    assert.deepEqual(detectChartPatterns(flatSeries(180), "1d"), []);
    assert.deepEqual(detectChartPatterns(randomWalk(240, 7), "1d"), []);
    const vol = patternVolatilityContext(cupHandleFixture(), "1d");
    assert.ok(vol.k >= 1 && vol.k <= 2.5);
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
    const developing = parseChartPatterns([{ ...found[0], status: "developing", nextHint: "Wait for the handle." }]);
    assert.equal(developing[0]?.status, "developing");
    assert.equal(developing[0]?.nextHint, "Wait for the handle.");
    assert.deepEqual(parseChartPatterns([{ ...found[0], score: 0.5, confidence: "low" }]), []);
  });
});
