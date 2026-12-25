/**
 * Deterministic chart-pattern detector for daily and weekly candles.
 * Pure TypeScript: no network, no LLM, JSON-serializable results so the same
 * model can later ride the phone-charts bundle.
 */

import type { ChartCandle, ChartInterval, ChartTime } from "@/lib/charts/types";

export const PATTERN_MIN_SCORE = 0.78;
export const PATTERN_MIN_SCORE_CUP_HS = 0.72;
export const PATTERN_MAX_RESULTS = 2;
export const CUP_MAX_DEPTH = 0.45;
export const CUP_MAX_HANDLE = 0.2;
/** O'Neil cups often finish with the right rim as much as ~8–10% away from the left rim. */
export const CUP_MAX_RIM_GAP = 0.09;
export const HS_MAX_SHOULDER_GAP = 0.09;
export const HS_MAX_NECK_SLOPE = 0.55;
export const PATTERN_ATR_PERIOD = 14;
export const PATTERN_ZIGZAG_ATR_MULT = 2.15;

export type PatternInterval = "1d" | "1wk";
export type PatternKind =
  | "cup-handle"
  | "head-shoulders"
  | "inverse-head-shoulders"
  | "double-top"
  | "double-bottom";
export type PatternStatus = "forming" | "triggered";
export type PatternConfidence = "high" | "medium" | "low";
export type PatternPivotKind = "high" | "low";

export type PatternPivot = {
  index: number;
  time: ChartTime;
  price: number;
  kind: PatternPivotKind;
};

export type PatternPoint = {
  time: ChartTime;
  price: number;
};

export type PatternNeckline = {
  start: PatternPoint;
  end: PatternPoint;
  /** Price change per bar. Zero is a flat neckline or rim. */
  slope: number;
};

export type ChartPattern = {
  id: string;
  kind: PatternKind;
  status: PatternStatus;
  /** Deterministic 0–1 quality. Display only when this clears the family min score. */
  score: number;
  confidence: PatternConfidence;
  interval: PatternInterval;
  pivots: PatternPivot[];
  contour: PatternPoint[];
  neckline: PatternNeckline;
  breakout: number;
  invalidation: number;
  target: number;
  /** Measured-move percent from the neckline/rim breakout. Bearish patterns are negative. */
  targetPct: number;
  /** True when the latest close has already reached or passed the measured-move target. */
  targetReached: boolean;
  volumeNote: string | null;
  startIndex: number;
  endIndex: number;
  startTime: ChartTime;
  endTime: ChartTime;
};

const KIND_LABEL: Record<PatternKind, string> = {
  "cup-handle": "Cup & Handle",
  "head-shoulders": "Head & Shoulders",
  "inverse-head-shoulders": "Inverse H&S",
  "double-top": "Double Top",
  "double-bottom": "Double Bottom",
};

export function isPatternInterval(interval: ChartInterval): interval is PatternInterval {
  return interval === "1d" || interval === "1wk";
}

export function patternLabel(kind: PatternKind): string {
  return KIND_LABEL[kind];
}

export function isBearishPattern(kind: PatternKind): boolean {
  return kind === "head-shoulders" || kind === "double-top";
}

/** Projected measured-move percent from the neckline or rim, independent of the latest close. */
export function projectedTargetPct(breakout: number, target: number): number {
  if (!(breakout > 0) || !Number.isFinite(target)) return 0;
  return ((target - breakout) / breakout) * 100;
}

export function hasReachedTarget(kind: PatternKind, close: number, target: number): boolean {
  if (!Number.isFinite(close) || !Number.isFinite(target)) return false;
  return isBearishPattern(kind) ? close <= target : close >= target;
}

export function patternTargetText(pattern: Pick<ChartPattern, "target" | "targetPct" | "targetReached">): string {
  if (pattern.targetReached) return `Target $${pattern.target.toFixed(2)} (reached)`;
  const pct = `${pattern.targetPct >= 0 ? "+" : ""}${pattern.targetPct.toFixed(1)}%`;
  return `Target ${pct}`;
}

export function patternReadout(pattern: ChartPattern): string {
  const status = pattern.status === "triggered" ? "Triggered" : "Forming";
  const volume = pattern.volumeNote ? ` · ${pattern.volumeNote}` : "";
  return `${patternLabel(pattern.kind)} · ${status} · ${patternTargetText(pattern)}${volume}`;
}

export function patternMinScore(kind: PatternKind): number {
  return kind === "double-top" || kind === "double-bottom" ? PATTERN_MIN_SCORE : PATTERN_MIN_SCORE_CUP_HS;
}

export function confidenceTier(score: number, kind?: PatternKind): PatternConfidence {
  const floor = kind ? patternMinScore(kind) : PATTERN_MIN_SCORE;
  if (score >= floor) return "high";
  if (score >= 0.62) return "medium";
  return "low";
}

function clearsFamilyGate(pattern: Pick<ChartPattern, "kind" | "score" | "confidence">): boolean {
  return pattern.score >= patternMinScore(pattern.kind) && pattern.confidence === "high";
}

/** JSON round-trip helper for a later phone-charts sync. Drops anything below the display gate. */
export function serializeChartPatterns(patterns: readonly ChartPattern[]): ChartPattern[] {
  return patterns
    .filter((pattern) => clearsFamilyGate(pattern))
    .map((pattern) => JSON.parse(JSON.stringify(pattern)) as ChartPattern);
}

export function parseChartPatterns(raw: unknown): ChartPattern[] {
  if (!Array.isArray(raw)) return [];
  const out: ChartPattern[] = [];
  for (const item of raw) {
    const parsed = parseOnePattern(item);
    if (parsed) out.push(parsed);
    if (out.length >= PATTERN_MAX_RESULTS) break;
  }
  return out;
}

export function detectChartPatterns(candles: readonly ChartCandle[], interval: ChartInterval): ChartPattern[] {
  if (!isPatternInterval(interval)) return [];
  const bars = sanitizeCandles(candles);
  const minBars = interval === "1wk" ? 24 : 80;
  if (bars.length < minBars) return [];

  const atrs = wilderAtr(bars, PATTERN_ATR_PERIOD);
  const pivots = atrSwingPivots(bars, atrs, PATTERN_ZIGZAG_ATR_MULT);
  if (pivots.length < 3) return [];

  const candidates = [
    ...findCupHandles(bars, pivots, atrs, interval),
    ...findHeadShoulders(bars, pivots, atrs, interval, false),
    ...findHeadShoulders(bars, pivots, atrs, interval, true),
    ...findDoubles(bars, pivots, atrs, interval, false),
    ...findDoubles(bars, pivots, atrs, interval, true),
  ]
    .filter((pattern) => clearsFamilyGate(pattern))
    .sort((a, b) => b.score - a.score || b.endIndex - a.endIndex);

  return pickNonOverlapping(candidates, PATTERN_MAX_RESULTS);
}

export function atrSwingPivots(
  candles: readonly ChartCandle[],
  atrs: readonly (number | null)[] = wilderAtr(candles, PATTERN_ATR_PERIOD),
  mult = PATTERN_ZIGZAG_ATR_MULT,
): PatternPivot[] {
  if (candles.length < PATTERN_ATR_PERIOD + 4) return [];
  const pivots: PatternPivot[] = [];
  let dir: 0 | 1 | -1 = 0;
  let extremeIdx = 0;
  let extremeHigh = candles[0]!.high;
  let extremeLow = candles[0]!.low;

  const thresholdAt = (i: number) => {
    const atr = atrs[i] ?? firstFinite(atrs) ?? Math.max(candles[i]!.high - candles[i]!.low, candles[i]!.close * 0.01);
    return Math.max(atr * mult, candles[i]!.close * 0.012);
  };

  for (let i = 1; i < candles.length; i++) {
    const bar = candles[i]!;
    const th = thresholdAt(i);
    if (dir === 0) {
      if (bar.high > extremeHigh) {
        extremeHigh = bar.high;
        extremeIdx = i;
      }
      if (bar.low < extremeLow) {
        extremeLow = bar.low;
      }
      if (bar.high >= extremeLow + th && bar.high >= extremeHigh) {
        dir = 1;
        extremeIdx = i;
        extremeHigh = bar.high;
      } else if (bar.low <= extremeHigh - th && bar.low <= extremeLow) {
        dir = -1;
        extremeIdx = i;
        extremeLow = bar.low;
      }
      continue;
    }
    if (dir === 1) {
      if (bar.high >= extremeHigh) {
        extremeHigh = bar.high;
        extremeIdx = i;
      } else if (extremeHigh - bar.low >= th) {
        pivots.push(pivotAt(candles, extremeIdx, extremeHigh, "high"));
        dir = -1;
        extremeLow = bar.low;
        extremeIdx = i;
      }
    } else if (bar.low <= extremeLow) {
      extremeLow = bar.low;
      extremeIdx = i;
    } else if (bar.high - extremeLow >= th) {
      pivots.push(pivotAt(candles, extremeIdx, extremeLow, "low"));
      dir = 1;
      extremeHigh = bar.high;
      extremeIdx = i;
    }
  }
  return pivots;
}

function findCupHandles(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
): ChartPattern[] {
  const minCup = interval === "1wk" ? 7 : 35;
  const maxCup = interval === "1wk" ? 65 : 220;
  const minHandle = interval === "1wk" ? 1 : 4;
  const maxHandle = interval === "1wk" ? 8 : 30;
  const lookback = interval === "1wk" ? 130 : 390;
  const found: ChartPattern[] = [];
  const highs = pivots.filter((pivot) => pivot.kind === "high");

  for (let i = 0; i < highs.length; i++) {
    const left = highs[i]!;
    if (bars.length - 1 - left.index > lookback) continue;
    for (let j = i + 1; j < highs.length; j++) {
      const right = highs[j]!;
      const cupBars = right.index - left.index;
      if (cupBars < minCup) continue;
      if (cupBars > maxCup) break;

      const rim = (left.price + right.price) / 2;
      if (!(rim > 0)) continue;
      if (barsExceedRim(bars, left.index, right.index, rim, 0.035)) continue;

      const cup = lowestBarBetween(bars, left.index, right.index);
      if (!cup || !(cup.price > 0) || cup.price >= rim) continue;
      const depthPct = (rim - cup.price) / rim;
      if (depthPct < 0.12 || depthPct > CUP_MAX_DEPTH) continue;

      const rimGap = Math.abs(left.price - right.price) / rim;
      if (rimGap > CUP_MAX_RIM_GAP) continue;

      const troughPos = (cup.index - left.index) / cupBars;
      if (troughPos < 0.28 || troughPos > 0.72) continue;
      if (!cupIsRounded(bars, left.index, cup.index, right.index, rim, cup.price)) continue;

      const handlePivot = pivots.find((pivot) => pivot.kind === "low" && pivot.index > right.index);
      let handleLow: PatternPivot | null = null;
      let handleEnd = right.index;
      if (handlePivot) {
        const handleBars = handlePivot.index - right.index;
        if (handleBars >= minHandle && handleBars <= maxHandle) {
          handleLow = handlePivot;
          handleEnd = handlePivot.index;
        }
      }
      if (!handleLow) {
        const pull = deepestLowAfter(bars, right.index, Math.min(bars.length - 1, right.index + maxHandle));
        if (!pull) continue;
        const handleBars = pull.index - right.index;
        if (handleBars < minHandle) continue;
        handleLow = pull;
        handleEnd = pull.index;
      }
      if (!handleLow) continue;

      const handleDepth = (right.price - handleLow.price) / right.price;
      if (handleDepth < 0.025 || handleDepth > CUP_MAX_HANDLE) continue;
      const cupHeight = rim - cup.price;
      const upperHalf = cup.price + cupHeight * 0.5;
      if (handleLow.price < upperHalf) continue;
      if (handleLow.price >= right.price) continue;

      const last = bars[bars.length - 1]!;
      if (last.close < handleLow.price) continue;
      const breakout = Math.max(left.price, right.price);
      const status: PatternStatus = last.close > breakout ? "triggered" : "forming";
      if (status === "forming" && bars.length - 1 - handleEnd > (interval === "1wk" ? 10 : 35)) continue;

      const depth = breakout - cup.price;
      const target = breakout + depth;
      const invalidation = handleLow.price;
      const volume = volumeCheck(bars, {
        dryFrom: right.index,
        dryTo: handleEnd,
        baseFrom: left.index,
        baseTo: right.index,
        breakoutIndex: status === "triggered" ? firstCloseBeyond(bars, handleEnd, breakout, "above") : null,
      });
      if (!volume.confirmed && status === "forming") continue;

      const geometry =
        0.34 * bandScore(depthPct, 0.12, CUP_MAX_DEPTH, 0.18, 0.32) +
        0.22 * (1 - rimGap / CUP_MAX_RIM_GAP) +
        0.16 * (1 - Math.abs(troughPos - 0.5) / 0.22) +
        0.16 * cupHandleScore(handleDepth) +
        0.12 * (handleLow.price >= upperHalf ? 1 : 0);
      const score = composeScore(geometry, volume.score, recencyScore(bars.length, handleEnd, lookback));
      if (score < patternMinScore("cup-handle")) continue;

      const contour = cupContour(bars, left, cup, right, handleLow);
      found.push(
        finishPattern({
          kind: "cup-handle",
          status,
          score,
          interval,
          pivots: [left, cup, right, handleLow],
          contour,
          neckline: {
            start: { time: left.time, price: breakout },
            end: { time: bars[bars.length - 1]!.time, price: breakout },
            slope: 0,
          },
          breakout,
          invalidation,
          target,
          lastClose: last.close,
          volumeNote: volume.note,
          startIndex: left.index,
          endIndex: Math.max(handleEnd, bars.length - 1),
          bars,
        }),
      );
    }
  }
  return found;
}

function findHeadShoulders(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  inverse: boolean,
): ChartPattern[] {
  const lookback = interval === "1wk" ? 70 : 220;
  const minSpan = interval === "1wk" ? 8 : 28;
  const maxSpan = interval === "1wk" ? 52 : 180;
  const found: ChartPattern[] = [];
  const peakKind: PatternPivotKind = inverse ? "low" : "high";
  const neckKind: PatternPivotKind = inverse ? "high" : "low";

  for (let i = 0; i < pivots.length - 4; i++) {
    const ls = pivots[i]!;
    const n1 = pivots[i + 1]!;
    const head = pivots[i + 2]!;
    const n2 = pivots[i + 3]!;
    const rs = pivots[i + 4]!;
    if (ls.kind !== peakKind || n1.kind !== neckKind || head.kind !== peakKind || n2.kind !== neckKind || rs.kind !== peakKind) {
      continue;
    }
    if (bars.length - 1 - ls.index > lookback) continue;
    const span = rs.index - ls.index;
    if (span < minSpan || span > maxSpan) continue;

    const shoulderGap = Math.abs(ls.price - rs.price) / Math.max(ls.price, rs.price);
    if (shoulderGap > HS_MAX_SHOULDER_GAP) continue;

    const neckAtHead = interpolatePrice(n1, n2, head.index);
    const atr = atrs[head.index] ?? firstFinite(atrs) ?? 0;
    if (inverse) {
      if (!(head.price < ls.price && head.price < rs.price)) continue;
      const exceed = (Math.min(ls.price, rs.price) - head.price) / Math.min(ls.price, rs.price);
      if (exceed < 0.035) continue;
      if (neckAtHead - head.price < Math.max(atr * 1.4, head.price * 0.04)) continue;
    } else {
      if (!(head.price > ls.price && head.price > rs.price)) continue;
      const exceed = (head.price - Math.max(ls.price, rs.price)) / Math.max(ls.price, rs.price);
      if (exceed < 0.035) continue;
      if (head.price - neckAtHead < Math.max(atr * 1.4, head.price * 0.04)) continue;
    }

    const height = Math.abs(head.price - neckAtHead);
    const neckSlopePct = Math.abs(n2.price - n1.price) / height;
    if (neckSlopePct > HS_MAX_NECK_SLOPE) continue;
    if (Math.abs(n1.index - ls.index) < 2 || Math.abs(rs.index - n2.index) < 2) continue;

    const last = bars[bars.length - 1]!;
    const neckNow = necklineAt(n1, n2, bars.length - 1);
    const status: PatternStatus = inverse ? (last.close > neckNow ? "triggered" : "forming") : last.close < neckNow ? "triggered" : "forming";
    if (status === "forming" && bars.length - 1 - rs.index > (interval === "1wk" ? 8 : 28)) continue;
    if (inverse && last.close < head.price) continue;
    if (!inverse && last.close > head.price) continue;

    const invalidation = rs.price;
    const target = inverse ? neckNow + height : neckNow - height;
    const breakout = neckNow;
    const volume = volumeCheck(bars, {
      dryFrom: n2.index,
      dryTo: rs.index,
      baseFrom: ls.index,
      baseTo: n2.index,
      breakoutIndex: status === "triggered" ? firstCloseBeyond(bars, rs.index, neckNow, inverse ? "above" : "below") : null,
    });
    if (!volume.confirmed && status === "forming") continue;

    const exceed = inverse
      ? (Math.min(ls.price, rs.price) - head.price) / Math.min(ls.price, rs.price)
      : (head.price - Math.max(ls.price, rs.price)) / Math.max(ls.price, rs.price);
    const geometry =
      0.3 * Math.max(0.5, 1 - shoulderGap / HS_MAX_SHOULDER_GAP) +
      0.28 * Math.min(1, exceed / 0.08) +
      0.22 * Math.max(0.5, 1 - neckSlopePct / HS_MAX_NECK_SLOPE) +
      0.2 * symmetrySpan(ls.index, head.index, rs.index);
    const score = composeScore(geometry, volume.score, recencyScore(bars.length, rs.index, lookback));
    if (score < patternMinScore(inverse ? "inverse-head-shoulders" : "head-shoulders")) continue;

    found.push(
      finishPattern({
        kind: inverse ? "inverse-head-shoulders" : "head-shoulders",
        status,
        score,
        interval,
        pivots: [ls, n1, head, n2, rs],
        contour: [ls, n1, head, n2, rs].map((pivot) => ({ time: pivot.time, price: pivot.price })),
        neckline: {
          start: { time: n1.time, price: n1.price },
          end: { time: n2.time, price: n2.price },
          slope: (n2.price - n1.price) / Math.max(1, n2.index - n1.index),
        },
        breakout,
        invalidation,
        target,
        lastClose: last.close,
        volumeNote: volume.note,
        startIndex: ls.index,
        endIndex: Math.max(rs.index, bars.length - 1),
        bars,
      }),
    );
  }
  return found;
}

function findDoubles(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  bottom: boolean,
): ChartPattern[] {
  const lookback = interval === "1wk" ? 60 : 200;
  const minSep = interval === "1wk" ? 4 : 12;
  const maxSep = interval === "1wk" ? 36 : 120;
  const found: ChartPattern[] = [];
  const peakKind: PatternPivotKind = bottom ? "low" : "high";
  const neckKind: PatternPivotKind = bottom ? "high" : "low";

  for (let i = 0; i < pivots.length - 2; i++) {
    const a = pivots[i]!;
    const neck = pivots[i + 1]!;
    const b = pivots[i + 2]!;
    if (a.kind !== peakKind || neck.kind !== neckKind || b.kind !== peakKind) continue;
    if (bars.length - 1 - a.index > lookback) continue;
    const sep = b.index - a.index;
    if (sep < minSep || sep > maxSep) continue;

    const peak = bottom ? Math.min(a.price, b.price) : Math.max(a.price, b.price);
    const twinGap = Math.abs(a.price - b.price) / Math.max(a.price, b.price);
    if (twinGap > 0.028) continue;

    const height = Math.abs(peak - neck.price);
    const heightPct = height / peak;
    if (heightPct < 0.06 || heightPct > 0.28) continue;
    const atr = atrs[neck.index] ?? firstFinite(atrs) ?? 0;
    if (height < atr * 1.6) continue;

    const mid = (a.index + b.index) / 2;
    if (Math.abs(neck.index - mid) / sep > 0.28) continue;

    const last = bars[bars.length - 1]!;
    const status: PatternStatus = bottom ? (last.close > neck.price ? "triggered" : "forming") : last.close < neck.price ? "triggered" : "forming";
    if (status === "forming" && bars.length - 1 - b.index > (interval === "1wk" ? 8 : 28)) continue;
    if (bottom && last.close < Math.min(a.price, b.price) * 0.97) continue;
    if (!bottom && last.close > Math.max(a.price, b.price) * 1.03) continue;

    const invalidation = bottom ? Math.min(a.price, b.price) : Math.max(a.price, b.price);
    const target = bottom ? neck.price + height : neck.price - height;
    const volume = volumeCheck(bars, {
      dryFrom: neck.index,
      dryTo: b.index,
      baseFrom: a.index,
      baseTo: neck.index,
      breakoutIndex: status === "triggered" ? firstCloseBeyond(bars, b.index, neck.price, bottom ? "above" : "below") : null,
    });
    if (!volume.confirmed && status === "forming") continue;

    const geometry =
      0.38 * (1 - twinGap / 0.028) +
      0.27 * bandScore(heightPct, 0.06, 0.28, 0.09, 0.2) +
      0.2 * (1 - Math.abs(neck.index - mid) / sep / 0.28) +
      0.15 * Math.min(1, height / Math.max(atr * 2.4, peak * 0.08));
    const score = composeScore(geometry, volume.score, recencyScore(bars.length, b.index, lookback));
    if (score < PATTERN_MIN_SCORE) continue;

    found.push(
      finishPattern({
        kind: bottom ? "double-bottom" : "double-top",
        status,
        score,
        interval,
        pivots: [a, neck, b],
        contour: [a, neck, b].map((pivot) => ({ time: pivot.time, price: pivot.price })),
        neckline: {
          start: { time: neck.time, price: neck.price },
          end: { time: bars[bars.length - 1]!.time, price: neck.price },
          slope: 0,
        },
        breakout: neck.price,
        invalidation,
        target,
        lastClose: last.close,
        volumeNote: volume.note,
        startIndex: a.index,
        endIndex: Math.max(b.index, bars.length - 1),
        bars,
      }),
    );
  }
  return found;
}

function finishPattern(input: {
  kind: PatternKind;
  status: PatternStatus;
  score: number;
  interval: PatternInterval;
  pivots: PatternPivot[];
  contour: PatternPoint[];
  neckline: PatternNeckline;
  breakout: number;
  invalidation: number;
  target: number;
  lastClose: number;
  volumeNote: string | null;
  startIndex: number;
  endIndex: number;
  bars: readonly ChartCandle[];
}): ChartPattern {
  const start = input.bars[input.startIndex]!;
  const end = input.bars[Math.min(input.endIndex, input.bars.length - 1)]!;
  const targetPct = projectedTargetPct(input.breakout, input.target);
  const score = round4(clamp01(input.score));
  return {
    id: `${input.kind}:${input.startIndex}:${input.pivots[input.pivots.length - 1]!.index}`,
    kind: input.kind,
    status: input.status,
    score,
    confidence: confidenceTier(score, input.kind),
    interval: input.interval,
    pivots: input.pivots.map((pivot) => ({ ...pivot })),
    contour: input.contour.map((point) => ({ ...point })),
    neckline: {
      start: { ...input.neckline.start },
      end: { ...input.neckline.end },
      slope: input.neckline.slope,
    },
    breakout: round4(input.breakout),
    invalidation: round4(input.invalidation),
    target: round4(input.target),
    targetPct: round4(targetPct),
    targetReached: hasReachedTarget(input.kind, input.lastClose, input.target),
    volumeNote: input.volumeNote,
    startIndex: input.startIndex,
    endIndex: input.endIndex,
    startTime: start.time,
    endTime: end.time,
  };
}

function pickNonOverlapping(patterns: readonly ChartPattern[], max: number): ChartPattern[] {
  const kept: ChartPattern[] = [];
  for (const pattern of patterns) {
    if (kept.some((other) => overlaps(pattern, other))) continue;
    kept.push(pattern);
    if (kept.length >= max) break;
  }
  return kept;
}

function overlaps(a: ChartPattern, b: ChartPattern): boolean {
  const start = Math.max(a.startIndex, b.startIndex);
  const end = Math.min(a.endIndex, b.endIndex);
  if (end < start) return false;
  const overlap = end - start + 1;
  const shorter = Math.min(a.endIndex - a.startIndex + 1, b.endIndex - b.startIndex + 1);
  return overlap / Math.max(1, shorter) >= 0.28;
}

function composeScore(geometry: number, volume: number, recency: number): number {
  return clamp01(0.68 * clamp01(geometry) + 0.2 * clamp01(volume) + 0.12 * clamp01(recency));
}

function volumeCheck(
  bars: readonly ChartCandle[],
  window: {
    dryFrom: number;
    dryTo: number;
    baseFrom: number;
    baseTo: number;
    breakoutIndex: number | null;
  },
): { score: number; confirmed: boolean; note: string | null } {
  const base = avgVolume(bars, window.baseFrom, window.baseTo);
  const dry = avgVolume(bars, window.dryFrom, window.dryTo);
  const recent = avgVolume(bars, Math.max(0, bars.length - 21), bars.length - 1);
  let score = 0.35;
  let confirmed = false;
  let note: string | null = "Volume unconfirmed";

  if (base > 0 && dry > 0 && dry <= base * 0.82) {
    score = 0.86;
    confirmed = true;
    note = "Volume dry-up";
  }
  if (window.breakoutIndex != null) {
    const burst = bars[window.breakoutIndex]?.volume ?? 0;
    if (recent > 0 && burst >= recent * 1.25) {
      score = Math.max(score, 0.94);
      confirmed = true;
      note = note === "Volume dry-up" ? "Dry-up then breakout volume" : "Breakout volume expansion";
    }
  }
  if (!confirmed) score = 0.28;
  return { score, confirmed, note };
}

function cupIsRounded(
  bars: readonly ChartCandle[],
  left: number,
  trough: number,
  right: number,
  rim: number,
  cupLow: number,
): boolean {
  const depth = rim - cupLow;
  if (!(depth > 0)) return false;
  const leftDrop = bars[Math.min(trough, left + Math.max(2, Math.round((trough - left) * 0.35)))]!;
  const rightRise = bars[Math.max(trough, right - Math.max(2, Math.round((right - trough) * 0.35)))]!;
  if (leftDrop.low > rim - depth * 0.18) return false;
  if (rightRise.low > rim - depth * 0.18) return false;
  let belowMid = 0;
  const mid = rim - depth * 0.45;
  for (let i = left; i <= right; i++) {
    if (bars[i]!.low <= mid) belowMid += 1;
  }
  return belowMid >= Math.max(4, Math.round((right - left) * 0.18));
}

function cupContour(
  bars: readonly ChartCandle[],
  left: PatternPivot,
  cup: PatternPivot,
  right: PatternPivot,
  handle: PatternPivot,
): PatternPoint[] {
  const points: PatternPoint[] = [{ time: left.time, price: left.price }];
  const step = Math.max(1, Math.round((right.index - left.index) / 10));
  for (let i = left.index + step; i < right.index; i += step) {
    points.push({ time: bars[i]!.time, price: bars[i]!.low });
  }
  points.push({ time: cup.time, price: cup.price });
  points.push({ time: right.time, price: right.price });
  points.push({ time: handle.time, price: handle.price });
  return uniqueTimes(points);
}

function lowestBarBetween(bars: readonly ChartCandle[], left: number, right: number): PatternPivot | null {
  if (right - left < 2) return null;
  let best = left + 1;
  for (let i = left + 1; i < right; i++) {
    if (bars[i]!.low < bars[best]!.low) best = i;
  }
  return pivotAt(bars, best, bars[best]!.low, "low");
}

function barsExceedRim(
  bars: readonly ChartCandle[],
  left: number,
  right: number,
  rim: number,
  tolerance: number,
): boolean {
  const cap = rim * (1 + tolerance);
  for (let i = left + 1; i < right; i++) {
    if (bars[i]!.high > cap) return true;
  }
  return false;
}

function deepestLowAfter(bars: readonly ChartCandle[], from: number, to: number): PatternPivot | null {
  if (to <= from) return null;
  let best = from + 1;
  for (let i = from + 1; i <= to; i++) {
    if (bars[i]!.low < bars[best]!.low) best = i;
  }
  if (best <= from) return null;
  return pivotAt(bars, best, bars[best]!.low, "low");
}

function firstCloseBeyond(
  bars: readonly ChartCandle[],
  from: number,
  level: number,
  side: "above" | "below",
): number | null {
  for (let i = Math.max(0, from); i < bars.length; i++) {
    if (side === "above" && bars[i]!.close > level) return i;
    if (side === "below" && bars[i]!.close < level) return i;
  }
  return null;
}

function recencyScore(length: number, endIndex: number, lookback: number): number {
  const age = length - 1 - endIndex;
  if (age <= 0) return 1;
  return clamp01(1 - age / lookback);
}

function symmetrySpan(left: number, mid: number, right: number): number {
  const a = mid - left;
  const b = right - mid;
  const span = a + b;
  if (span <= 0) return 0;
  return clamp01(1 - Math.abs(a - b) / span);
}

function cupHandleScore(handleDepth: number): number {
  if (handleDepth > CUP_MAX_HANDLE) return 0;
  if (handleDepth <= 0.15) return 1;
  return 1 - 0.3 * ((handleDepth - 0.15) / (CUP_MAX_HANDLE - 0.15));
}

function bandScore(value: number, min: number, max: number, idealLo: number, idealHi: number): number {
  if (value < min || value > max) return 0;
  if (value >= idealLo && value <= idealHi) return 1;
  if (value < idealLo) return clamp01((value - min) / Math.max(1e-9, idealLo - min));
  return clamp01((max - value) / Math.max(1e-9, max - idealHi));
}

function interpolatePrice(a: PatternPivot, b: PatternPivot, index: number): number {
  if (b.index === a.index) return a.price;
  const t = (index - a.index) / (b.index - a.index);
  return a.price + (b.price - a.price) * t;
}

function necklineAt(a: PatternPivot, b: PatternPivot, index: number): number {
  return interpolatePrice(a, b, index);
}

function avgVolume(bars: readonly ChartCandle[], from: number, to: number): number {
  const start = Math.max(0, Math.min(from, to));
  const end = Math.min(bars.length - 1, Math.max(from, to));
  if (end < start) return 0;
  let sum = 0;
  let n = 0;
  for (let i = start; i <= end; i++) {
    const volume = bars[i]!.volume;
    if (Number.isFinite(volume) && volume > 0) {
      sum += volume;
      n += 1;
    }
  }
  return n === 0 ? 0 : sum / n;
}

function wilderAtr(bars: readonly Pick<ChartCandle, "high" | "low" | "close">[], period: number): Array<number | null> {
  const out: Array<number | null> = bars.map(() => null);
  if (period < 1 || bars.length < period) return out;
  const tr = bars.map((bar, i) => {
    const range = bar.high - bar.low;
    if (i === 0) return range;
    const prev = bars[i - 1]!.close;
    return Math.max(range, Math.abs(bar.high - prev), Math.abs(bar.low - prev));
  });
  let sum = 0;
  for (let i = 0; i < period; i++) sum += tr[i]!;
  let prev = sum / period;
  out[period - 1] = prev;
  for (let i = period; i < bars.length; i++) {
    prev = (prev * (period - 1) + tr[i]!) / period;
    out[i] = prev;
  }
  return out;
}

function sanitizeCandles(candles: readonly ChartCandle[]): ChartCandle[] {
  return candles.filter(
    (bar) =>
      [bar.open, bar.high, bar.low, bar.close, bar.volume].every((value) => typeof value === "number" && Number.isFinite(value)) &&
      bar.high >= bar.low &&
      (typeof bar.time === "number" || (typeof bar.time === "string" && bar.time.length > 0)),
  );
}

function pivotAt(bars: readonly ChartCandle[], index: number, price: number, kind: PatternPivotKind): PatternPivot {
  return { index, time: bars[index]!.time, price, kind };
}

function firstFinite(values: readonly (number | null)[]): number | null {
  for (const value of values) {
    if (value != null && Number.isFinite(value)) return value;
  }
  return null;
}

function uniqueTimes(points: PatternPoint[]): PatternPoint[] {
  const seen = new Set<string>();
  const out: PatternPoint[] = [];
  for (const point of points) {
    const key = String(point.time);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(point);
  }
  return out;
}

function parseOnePattern(raw: unknown): ChartPattern | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const kind = row.kind;
  if (
    kind !== "cup-handle" &&
    kind !== "head-shoulders" &&
    kind !== "inverse-head-shoulders" &&
    kind !== "double-top" &&
    kind !== "double-bottom"
  ) {
    return null;
  }
  const score = typeof row.score === "number" ? row.score : Number(row.score);
  if (!Number.isFinite(score) || score < patternMinScore(kind)) return null;
  const interval = row.interval === "1wk" ? "1wk" : row.interval === "1d" ? "1d" : null;
  if (!interval) return null;
  const status = row.status === "triggered" ? "triggered" : row.status === "forming" ? "forming" : null;
  if (!status) return null;
  if (!Array.isArray(row.pivots) || !Array.isArray(row.contour) || !row.neckline || typeof row.neckline !== "object") return null;
  return {
    id: typeof row.id === "string" ? row.id : `${kind}:${score}`,
    kind,
    status,
    score,
    confidence: "high",
    interval,
    pivots: row.pivots as PatternPivot[],
    contour: row.contour as PatternPoint[],
    neckline: row.neckline as PatternNeckline,
    breakout: Number(row.breakout),
    invalidation: Number(row.invalidation),
    target: Number(row.target),
    targetPct: Number(row.targetPct),
    targetReached: row.targetReached === true,
    volumeNote: typeof row.volumeNote === "string" ? row.volumeNote : null,
    startIndex: Number(row.startIndex),
    endIndex: Number(row.endIndex),
    startTime: row.startTime as ChartTime,
    endTime: row.endTime as ChartTime,
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
