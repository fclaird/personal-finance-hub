/**
 * Chart Patterns v2: triangles / VCP coils, flags, and flat bases.
 * Geometry is measured in log-price space. Results reuse the v1 ChartPattern
 * lifecycle and JSON model. Secondary thresholds become shape flags.
 */

import type { ChartCandle } from "@/lib/charts/types";
import type {
  ChartPattern,
  PatternDirection,
  PatternFitParts,
  PatternInterval,
  PatternKind,
  PatternNeckline,
  PatternPivot,
  PatternPoint,
  PatternStatus,
  PatternVolContext,
} from "@/lib/charts/patterns";

export type PatternV2Engine = {
  finishPattern: (input: {
    kind: PatternKind;
    status: PatternStatus;
    score: number;
    fit: PatternFitParts;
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
    completeIndex: number;
    bars: readonly ChartCandle[];
    direction?: PatternDirection;
    drawStyle?: "smooth" | "straight";
    boundaries?: PatternPoint[][];
    contractionArc?: PatternPoint[];
    shapeFlags?: string[];
  }) => ChartPattern;
  volumeCheck: (
    bars: readonly ChartCandle[],
    window: {
      dryFrom: number;
      dryTo: number;
      baseFrom: number;
      baseTo: number;
      breakoutIndex: number | null;
    },
  ) => { score: number; confirmed: boolean; note: string | null };
  composeScore: (geometry: number, volume: number, recency: number) => number;
  recencyScore: (length: number, endIndex: number, lookback: number) => number;
  firstCloseBeyond: (
    bars: readonly ChartCandle[],
    from: number,
    level: number,
    side: "above" | "below",
  ) => number | null;
  sampleLogArc: (
    bars: readonly ChartCandle[],
    fromIndex: number,
    fromPrice: number,
    toIndex: number,
    toPrice: number,
    steps: number,
  ) => PatternPoint[];
  uniqueTimes: (points: PatternPoint[]) => PatternPoint[];
  pivotAt: (bars: readonly ChartCandle[], index: number, price: number, kind: "high" | "low") => PatternPivot;
  avgVolume: (bars: readonly ChartCandle[], from: number, to: number) => number;
  bandScore: (value: number, min: number, max: number, idealLo: number, idealHi: number) => number;
  firstFinite: (values: readonly (number | null)[]) => number | null;
  patternMinScore: () => number;
};

const FLAT_LOG = Math.log(1.034);
const TOUCH_LOG = Math.log(1.03);
const CONTAIN_LOG = Math.log(1.028);
const MIN_COIL_LOG = Math.log(1.07);
const MAX_TRIANGLE_LOG = Math.log(2.2);
const CONTRACT_MAX = 0.76;
const FLAG_POLE_MIN_1D = Math.log(1.1);
const FLAG_POLE_MIN_1WK = Math.log(1.12);
const FLAG_RETRACE_MAX = 0.5;
const FLAT_BASE_MIN_LOG = Math.log(1.045);
const FLAT_BASE_MAX_LOG = Math.log(1.2);

type LogLine = {
  i0: number;
  log0: number;
  slope: number;
};

function safeLog(price: number): number {
  return Math.log(Math.max(price, 1e-9));
}

function logGap(a: number, b: number): number {
  return Math.abs(safeLog(a) - safeLog(b));
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function lineFrom(a: PatternPivot, b: PatternPivot): LogLine {
  const span = Math.max(1, b.index - a.index);
  return { i0: a.index, log0: safeLog(a.price), slope: (safeLog(b.price) - safeLog(a.price)) / span };
}

function flatLine(index: number, price: number): LogLine {
  return { i0: index, log0: safeLog(price), slope: 0 };
}

function priceOn(line: LogLine, index: number): number {
  return Math.exp(line.log0 + line.slope * (index - line.i0));
}

function logOn(line: LogLine, index: number): number {
  return line.log0 + line.slope * (index - line.i0);
}

function pivotsIn(
  pivots: readonly PatternPivot[],
  from: number,
  to: number,
  kind: PatternPivot["kind"],
): PatternPivot[] {
  return pivots.filter((pivot) => pivot.kind === kind && pivot.index >= from && pivot.index <= to);
}

function localSwings(
  bars: readonly ChartCandle[],
  from: number,
  to: number,
  kind: PatternPivot["kind"],
  radius = 2,
): PatternPivot[] {
  const out: PatternPivot[] = [];
  const start = Math.max(radius, from);
  const end = Math.min(bars.length - 1 - radius, to);
  for (let i = start; i <= end; i++) {
    const price = kind === "high" ? bars[i]!.high : bars[i]!.low;
    let extreme = true;
    for (let j = i - radius; j <= i + radius; j++) {
      if (j === i) continue;
      if (kind === "high" ? bars[j]!.high > price : bars[j]!.low < price) {
        extreme = false;
        break;
      }
    }
    if (extreme) out.push({ index: i, time: bars[i]!.time, price, kind });
  }
  return out;
}

function mergePivots(primary: readonly PatternPivot[], extra: readonly PatternPivot[]): PatternPivot[] {
  const seen = new Set<number>();
  const out: PatternPivot[] = [];
  for (const pivot of [...primary, ...extra]) {
    if (seen.has(pivot.index)) continue;
    seen.add(pivot.index);
    out.push(pivot);
  }
  return out.sort((a, b) => a.index - b.index);
}

function barTouches(
  bars: readonly ChartCandle[],
  from: number,
  to: number,
  line: LogLine,
  side: "high" | "low",
  tol: number,
): number {
  let n = 0;
  for (let i = Math.max(1, from); i <= Math.min(bars.length - 2, to); i++) {
    const price = side === "high" ? bars[i]!.high : bars[i]!.low;
    const local =
      side === "high"
        ? price >= bars[i - 1]!.high && price >= bars[i + 1]!.high
        : price <= bars[i - 1]!.low && price <= bars[i + 1]!.low;
    if (local && Math.abs(safeLog(price) - logOn(line, i)) <= tol) n += 1;
  }
  return n;
}

function extremeBar(
  bars: readonly ChartCandle[],
  from: number,
  to: number,
  side: "high" | "low",
): { index: number; price: number } | null {
  if (to < from) return null;
  let best = from;
  for (let i = from; i <= to; i++) {
    if (side === "high" ? bars[i]!.high > bars[best]!.high : bars[i]!.low < bars[best]!.low) best = i;
  }
  return { index: best, price: side === "high" ? bars[best]!.high : bars[best]!.low };
}

function countTouches(points: readonly PatternPivot[], line: LogLine, tol: number): number {
  let n = 0;
  for (const point of points) {
    if (Math.abs(safeLog(point.price) - logOn(line, point.index)) <= tol) n += 1;
  }
  return n;
}

function barsStayInside(
  bars: readonly ChartCandle[],
  from: number,
  to: number,
  upper: LogLine,
  lower: LogLine,
): boolean {
  for (let i = from; i <= to; i++) {
    if (safeLog(bars[i]!.high) > logOn(upper, i) + CONTAIN_LOG) return false;
    if (safeLog(bars[i]!.low) < logOn(lower, i) - CONTAIN_LOG) return false;
  }
  return true;
}

function sampleStraight(
  bars: readonly ChartCandle[],
  from: number,
  to: number,
  line: LogLine,
): PatternPoint[] {
  const start = Math.max(0, from);
  const end = Math.min(bars.length - 1, to);
  const fromPrice = priceOn(line, start);
  const toPrice = priceOn(line, end);
  const span = Math.max(1, end - start);
  const points: PatternPoint[] = [];
  for (let i = start; i <= end; i++) {
    const t = (i - start) / span;
    points.push({ time: bars[i]!.time, price: fromPrice + (toPrice - fromPrice) * t });
  }
  return points;
}

function swingAmplitudes(pivots: readonly PatternPivot[]): number[] {
  const amps: number[] = [];
  for (let i = 1; i < pivots.length; i++) {
    amps.push(logGap(pivots[i]!.price, pivots[i - 1]!.price));
  }
  return amps;
}

function amplitudesContract(amps: readonly number[]): boolean {
  if (amps.length < 3) return false;
  const first = (amps[0]! + amps[1]!) / 2;
  const last = (amps[amps.length - 1]! + amps[amps.length - 2]!) / 2;
  return first > 0 && last / first <= 0.82;
}

function monotonicShare(bars: readonly ChartCandle[], from: number, to: number, up: boolean): number {
  if (to <= from) return 0;
  let good = 0;
  let n = 0;
  for (let i = from + 1; i <= to; i++) {
    n += 1;
    if (up ? bars[i]!.close >= bars[i - 1]!.close : bars[i]!.close <= bars[i - 1]!.close) good += 1;
  }
  return n === 0 ? 0 : good / n;
}

function firstCloseBeyondLine(
  bars: readonly ChartCandle[],
  from: number,
  line: LogLine,
  side: "above" | "below",
): number | null {
  for (let i = Math.max(0, from); i < bars.length; i++) {
    const level = priceOn(line, i);
    if (side === "above" && bars[i]!.close > level) return i;
    if (side === "below" && bars[i]!.close < level) return i;
  }
  return null;
}

function formingStale(interval: PatternInterval, bars: number, completeIndex: number): boolean {
  return bars - 1 - completeIndex > (interval === "1wk" ? 8 : 28);
}

function staleFlag(interval: PatternInterval, bars: number, completeIndex: number): string | null {
  if (!formingStale(interval, bars, completeIndex)) return null;
  const age = bars - 1 - completeIndex;
  const weeks = interval === "1wk" ? age : Math.max(1, Math.round(age / 5));
  return `Stale: ${weeks} weeks since completion`;
}

function volumeFlags(volume: { confirmed: boolean }): string[] {
  return volume.confirmed ? [] : ["Volume not confirmed"];
}

function uniqueFlags(flags: readonly (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const flag of flags) {
    if (!flag || out.includes(flag)) continue;
    out.push(flag);
  }
  return out;
}

function lookbackOf(interval: PatternInterval): number {
  return interval === "1wk" ? 72 : 220;
}

export function findV2Patterns(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  engine: PatternV2Engine,
  vol?: PatternVolContext,
): ChartPattern[] {
  return [
    ...findTriangles(bars, pivots, atrs, interval, engine, "ascending-triangle"),
    ...findTriangles(bars, pivots, atrs, interval, engine, "descending-triangle"),
    ...findTriangles(bars, pivots, atrs, interval, engine, "symmetrical-triangle"),
    ...findFlags(bars, pivots, atrs, interval, engine, true, vol),
    ...findFlags(bars, pivots, atrs, interval, engine, false, vol),
    ...findFlatBases(bars, pivots, atrs, interval, engine, vol),
  ];
}

function findTriangles(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  engine: PatternV2Engine,
  kind: "ascending-triangle" | "descending-triangle" | "symmetrical-triangle",
): ChartPattern[] {
  const lookback = lookbackOf(interval);
  const minSpan = interval === "1wk" ? 8 : 28;
  const maxSpan = interval === "1wk" ? 56 : 170;
  const found: ChartPattern[] = [];
  const last = bars.length - 1;
  const windowStart = Math.max(0, last - lookback);
  const highs = pivotsIn(pivots, windowStart, last, "high");
  const lows = pivotsIn(pivots, windowStart, last, "low");
  if (highs.length < 2 || lows.length < 2) return found;

  for (let hi = 0; hi < highs.length - 1; hi++) {
    for (let hj = hi + 1; hj < highs.length; hj++) {
      const leftHigh = highs[hi]!;
      const rightHigh = highs[hj]!;
      for (let li = 0; li < lows.length - 1; li++) {
        for (let lj = li + 1; lj < lows.length; lj++) {
          const leftLow = lows[li]!;
          const rightLow = lows[lj]!;
          const start = Math.min(leftHigh.index, leftLow.index);
          const complete = Math.max(rightHigh.index, rightLow.index);
          const span = complete - start;
          if (span < minSpan || span > maxSpan) continue;
          if (bars.length - 1 - start > lookback) continue;

          const windowHighs = mergePivots(
            pivotsIn(pivots, start, complete, "high"),
            localSwings(bars, start, complete, "high"),
          ).filter((pivot) => (kind === "ascending-triangle" ? pivot.index >= leftHigh.index : true));
          const windowLows = mergePivots(
            pivotsIn(pivots, start, complete, "low"),
            localSwings(bars, start, complete, "low"),
          ).filter((pivot) => (kind === "ascending-triangle" ? pivot.index >= leftLow.index : kind === "descending-triangle" ? pivot.index >= leftLow.index : true));
          if (windowHighs.length < 2 || windowLows.length < 2) continue;
          if (windowHighs.length + windowLows.length < 4) continue;

          let upper: LogLine;
          let lower: LogLine;
          if (kind === "ascending-triangle") {
            const topGap = logGap(leftHigh.price, rightHigh.price);
            if (topGap > FLAT_LOG) continue;
            if (!(rightLow.price > leftLow.price * 1.02)) continue;
            const resist = Math.max(leftHigh.price, rightHigh.price, ...windowHighs.map((pivot) => pivot.price));
            upper = flatLine(start, resist);
            lower = lineFrom(leftLow, rightLow);
            if (lower.slope <= 0) continue;
            if (Math.max(countTouches(windowHighs, upper, TOUCH_LOG), barTouches(bars, start, complete, upper, "high", FLAT_LOG)) < 2) continue;
            if (windowLows.length < 2) continue;
            if (countTouches(windowLows, lower, TOUCH_LOG) < 2) continue;
            if (!(windowLows[windowLows.length - 1]!.price > windowLows[0]!.price * 1.02)) continue;
            if (windowHighs.some((high) => high.price > priceOn(upper, high.index) * 1.034)) continue;
            const dip = extremeBar(bars, leftHigh.index, rightHigh.index, "low");
            if (!dip || safeLog(priceOn(upper, dip.index)) - safeLog(dip.price) < Math.log(1.12)) continue;
          } else if (kind === "descending-triangle") {
            const floorGap = logGap(leftLow.price, rightLow.price);
            if (floorGap > FLAT_LOG) continue;
            if (!(rightHigh.price < leftHigh.price * 0.98)) continue;
            const support = Math.min(leftLow.price, rightLow.price, ...windowLows.map((pivot) => pivot.price));
            lower = flatLine(start, support);
            upper = lineFrom(leftHigh, rightHigh);
            if (upper.slope >= 0) continue;
            if (Math.max(countTouches(windowLows, lower, TOUCH_LOG), barTouches(bars, start, complete, lower, "low", FLAT_LOG)) < 2) continue;
            if (windowHighs.length < 2) continue;
            if (countTouches(windowHighs, upper, TOUCH_LOG) < 2) continue;
            if (!(windowHighs[windowHighs.length - 1]!.price < windowHighs[0]!.price * 0.98)) continue;
            if (windowLows.some((low) => low.price < priceOn(lower, low.index) * 0.966)) continue;
          } else {
            if (!(rightHigh.price < leftHigh.price * 0.985)) continue;
            if (!(rightLow.price > leftLow.price * 1.015)) continue;
            upper = lineFrom(leftHigh, rightHigh);
            lower = lineFrom(leftLow, rightLow);
            if (upper.slope >= 0 || lower.slope <= 0) continue;
            if (windowHighs.length < 3 || windowLows.length < 3) continue;
            if (countTouches(windowHighs, upper, TOUCH_LOG) < 2) continue;
            if (countTouches(windowLows, lower, TOUCH_LOG) < 2) continue;
            if (!amplitudesContract(swingAmplitudes([...windowHighs, ...windowLows].sort((a, b) => a.index - b.index)))) continue;
            if (!windowHighs.every((high, idx) => idx === 0 || high.price <= windowHighs[idx - 1]!.price * 1.012)) continue;
            if (!windowLows.every((low, idx) => idx === 0 || low.price >= windowLows[idx - 1]!.price * 0.988)) continue;
          }

          const rangeStart = kind === "ascending-triangle" ? leftLow.index : kind === "descending-triangle" ? leftHigh.index : start;
          const startRange = logOn(upper, rangeStart) - logOn(lower, rangeStart);
          const endRange = logOn(upper, complete) - logOn(lower, complete);
          if (!(startRange >= MIN_COIL_LOG) || startRange > MAX_TRIANGLE_LOG) continue;
          if (!(endRange > Math.log(1.012))) continue;
          if (endRange / startRange > (kind === "symmetrical-triangle" ? 0.62 : CONTRACT_MAX)) continue;
          if (!barsStayInside(bars, start, complete, upper, lower)) continue;

          const coilPivots = [...windowHighs, ...windowLows].sort((a, b) => a.index - b.index);
          if (kind === "symmetrical-triangle" && !amplitudesContract(swingAmplitudes(coilPivots))) continue;

          const atr = atrs[complete] ?? engine.firstFinite(atrs) ?? 0;
          if (priceOn(upper, complete) - priceOn(lower, complete) < Math.max(atr * 0.8, priceOn(lower, complete) * 0.02)) {
            continue;
          }

          const resistNow = priceOn(upper, last);
          const supportNow = priceOn(lower, last);
          const upBreak = firstCloseBeyondLine(bars, complete, upper, "above");
          const downBreak = firstCloseBeyondLine(bars, complete, lower, "below");
          let direction: PatternDirection;
          let status: PatternStatus;
          let breakout: number;
          let invalidation: number;
          let triggerIndex: number | null;
          if (kind === "ascending-triangle") {
            direction = "bullish";
            breakout = resistNow;
            invalidation = priceOn(lower, complete);
            triggerIndex = upBreak;
            status = bars[last]!.close > breakout ? "triggered" : "forming";
          } else if (kind === "descending-triangle") {
            direction = "bearish";
            breakout = supportNow;
            invalidation = priceOn(upper, complete);
            triggerIndex = downBreak;
            status = bars[last]!.close < breakout ? "triggered" : "forming";
          } else if (upBreak != null && (downBreak == null || upBreak <= downBreak)) {
            direction = "bullish";
            breakout = resistNow;
            invalidation = supportNow;
            triggerIndex = upBreak;
            status = "triggered";
          } else if (downBreak != null) {
            direction = "bearish";
            breakout = supportNow;
            invalidation = resistNow;
            triggerIndex = downBreak;
            status = "triggered";
          } else {
            direction = "neutral";
            breakout = resistNow;
            invalidation = supportNow;
            triggerIndex = null;
            status = "forming";
          }
          const soft: Array<string | null> = [];
          if (triggerIndex == null && status === "forming") {
            const stale = staleFlag(interval, bars.length, complete);
            if (stale) soft.push(stale);
          }

          const height = priceOn(upper, rangeStart) - priceOn(lower, rangeStart);
          const target =
            direction === "bearish" ? breakout - height : direction === "bullish" ? breakout + height : breakout + height;
          const volume = engine.volumeCheck(bars, {
            dryFrom: Math.round((start + complete) / 2),
            dryTo: complete,
            baseFrom: start,
            baseTo: Math.round((start + complete) / 2),
            breakoutIndex: triggerIndex,
          });
          soft.push(...volumeFlags(volume));
          const flags = uniqueFlags(soft);

          const topTouches = Math.max(countTouches(windowHighs, upper, TOUCH_LOG), barTouches(bars, start, complete, upper, "high", TOUCH_LOG));
          const lowTouches = Math.max(countTouches(windowLows, lower, TOUCH_LOG), barTouches(bars, start, complete, lower, "low", TOUCH_LOG));
          const geometry = clamp01(
            0.28 * clamp01((topTouches + lowTouches - 3) / 3) +
              0.26 * clamp01(1 - endRange / startRange / CONTRACT_MAX) +
              0.22 * engine.bandScore(startRange, MIN_COIL_LOG, MAX_TRIANGLE_LOG, Math.log(1.1), Math.log(1.9)) +
              0.14 * (kind === "symmetrical-triangle" ? (amplitudesContract(swingAmplitudes(coilPivots)) ? 1 : 0.4) : 1) +
              0.1 * clamp01(1 - Math.abs((complete - start) / maxSpan - 0.45)) +
              (kind !== "symmetrical-triangle" && startRange > Math.log(1.45) && endRange / startRange <= 0.62 ? 0.26 : 0),
          );
          const recency = engine.recencyScore(bars.length, complete, lookback);
          const score = engine.composeScore(geometry, volume.score, recency);

          const upperFrom = kind === "descending-triangle" || kind === "symmetrical-triangle" ? leftHigh.index : start;
          const lowerFrom = kind === "ascending-triangle" || kind === "symmetrical-triangle" ? leftLow.index : start;
          const upperLine = sampleStraight(bars, upperFrom, last, upper);
          const lowerLine = sampleStraight(bars, lowerFrom, last, lower);
          const contractionArc =
            kind === "symmetrical-triangle"
              ? engine.uniqueTimes(coilPivots.map((pivot) => ({ time: pivot.time, price: pivot.price })))
              : undefined;
          const contour = engine.uniqueTimes([...upperLine, ...lowerLine, ...(contractionArc ?? [])]);
          const neckPrice = direction === "bearish" ? supportNow : resistNow;
          const neckStartPrice = direction === "bearish" ? priceOn(lower, start) : priceOn(upper, start);

          found.push(
            engine.finishPattern({
              kind,
              status,
              score,
              fit: { geometry, volume: volume.score, recency },
              interval,
              pivots: coilPivots,
              contour,
              neckline: {
                start: { time: bars[start]!.time, price: neckStartPrice },
                end: { time: bars[last]!.time, price: neckPrice },
                slope: (neckPrice - neckStartPrice) / Math.max(1, last - start),
              },
              breakout,
              invalidation,
              target,
              lastClose: bars[last]!.close,
              volumeNote: volume.note,
              startIndex: start,
              endIndex: last,
              completeIndex: complete,
              bars,
              direction,
              drawStyle: "straight",
              boundaries: [upperLine, lowerLine],
              contractionArc,
              shapeFlags: flags,
            }),
          );
        }
      }
    }
  }
  return found;
}

function findFlags(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  engine: PatternV2Engine,
  bull: boolean,
  vol?: PatternVolContext,
): ChartPattern[] {
  const lookback = interval === "1wk" ? 48 : 140;
  const poleMin = interval === "1wk" ? 2 : 5;
  const poleMax = interval === "1wk" ? 10 : 28;
  const flagMin = interval === "1wk" ? 2 : 6;
  const flagMax = interval === "1wk" ? 10 : 28;
  const poleNeed = interval === "1wk" ? FLAG_POLE_MIN_1WK : FLAG_POLE_MIN_1D;
  const found: ChartPattern[] = [];
  const last = bars.length - 1;
  const windowStart = Math.max(0, last - lookback);

  for (let poleStart = windowStart; poleStart <= last - poleMin - flagMin; poleStart++) {
    for (let poleEnd = poleStart + poleMin; poleEnd <= Math.min(last - flagMin, poleStart + poleMax); poleEnd++) {
      const poleFrom = bull
        ? extremeBar(bars, poleStart, poleEnd, "low")
        : extremeBar(bars, poleStart, poleEnd, "high");
      const poleTo = bull
        ? extremeBar(bars, poleStart, poleEnd, "high")
        : extremeBar(bars, poleStart, poleEnd, "low");
      if (!poleFrom || !poleTo) continue;
      if (poleTo.index <= poleFrom.index) continue;
      if (monotonicShare(bars, poleFrom.index, poleTo.index, bull) < 0.72) continue;
      const poleLog = bull ? safeLog(poleTo.price) - safeLog(poleFrom.price) : safeLog(poleFrom.price) - safeLog(poleTo.price);
      if (poleLog < poleNeed) continue;
      const poleBars = poleTo.index - poleFrom.index;
      if (poleBars < poleMin || poleBars > poleMax) continue;

      const flagStart = poleTo.index;
      for (let flagEnd = flagStart + flagMin; flagEnd <= Math.min(last, flagStart + flagMax); flagEnd++) {
        const flagHighs = pivotsIn(pivots, flagStart, flagEnd, "high");
        const flagLows = pivotsIn(pivots, flagStart, flagEnd, "low");
        const highA = flagHighs[0] ?? null;
        const highB = flagHighs[flagHighs.length - 1] ?? null;
        const lowA = flagLows[0] ?? null;
        const lowB = flagLows[flagLows.length - 1] ?? null;
        const upperHigh = extremeBar(bars, flagStart, flagEnd, "high");
        const lowerLow = extremeBar(bars, flagStart, flagEnd, "low");
        if (!upperHigh || !lowerLow) continue;

        let upper: LogLine;
        let lower: LogLine;
        if (highA && highB && highA.index !== highB.index && lowA && lowB && lowA.index !== lowB.index) {
          upper = lineFrom(highA, highB);
          lower = lineFrom(lowA, lowB);
        } else {
          upper = flatLine(flagStart, upperHigh.price);
          lower = flatLine(flagStart, lowerLow.price);
        }
        const slopeGap = Math.abs(upper.slope - lower.slope);
        if (slopeGap > 0.012) continue;
        if (bull && upper.slope > 0.004) continue;
        if (!bull && upper.slope < -0.004) continue;

        const flagRange = logOn(upper, flagEnd) - logOn(lower, flagEnd);
        if (!(flagRange > Math.log(1.012)) || flagRange > poleLog * 0.55) continue;
        const retrace = bull
          ? (safeLog(poleTo.price) - safeLog(lowerLow.price)) / poleLog
          : (safeLog(upperHigh.price) - safeLog(poleTo.price)) / poleLog;
        if (retrace < 0.12 || retrace > FLAG_RETRACE_MAX) continue;
        const priceRetrace = bull
          ? (poleTo.price - lowerLow.price) / Math.max(poleTo.price, 1e-9)
          : (upperHigh.price - poleTo.price) / Math.max(poleTo.price, 1e-9);
        const maxFlagRetrace = vol?.maxFlagRetrace ?? 0.25;
        if (priceRetrace > maxFlagRetrace) continue;
        if (!barsStayInside(bars, flagStart, flagEnd, upper, lower)) continue;
        if (flagHighs.length + flagLows.length < 1 && flagEnd - flagStart < (interval === "1wk" ? 3 : 8)) continue;

        const poleVol = engine.avgVolume(bars, poleFrom.index, poleTo.index);
        const flagVol = engine.avgVolume(bars, flagStart, flagEnd);
        if (!(poleVol > 0 && flagVol > 0 && flagVol <= poleVol * 0.86)) continue;

        const resistNow = priceOn(upper, last);
        const supportNow = priceOn(lower, last);
        const triggerIndex = bull
          ? firstCloseBeyondLine(bars, flagEnd, upper, "above")
          : firstCloseBeyondLine(bars, flagEnd, lower, "below");
        const status: PatternStatus = bull
          ? bars[last]!.close > resistNow
            ? "triggered"
            : "forming"
          : bars[last]!.close < supportNow
            ? "triggered"
            : "forming";
        const soft: Array<string | null> = [];
        if (triggerIndex == null && status === "forming") {
          const stale = staleFlag(interval, bars.length, flagEnd);
          if (stale) soft.push(stale);
        }

        const breakout = bull ? resistNow : supportNow;
        const invalidation = bull ? lowerLow.price : upperHigh.price;
        const poleHeight = Math.abs(poleTo.price - poleFrom.price);
        const target = bull ? breakout + poleHeight : breakout - poleHeight;
        const volume = engine.volumeCheck(bars, {
          dryFrom: flagStart,
          dryTo: flagEnd,
          baseFrom: poleFrom.index,
          baseTo: poleTo.index,
          breakoutIndex: triggerIndex,
        });
        soft.push(...volumeFlags(volume));
        const flags = uniqueFlags(soft);

        const atr = atrs[flagEnd] ?? engine.firstFinite(atrs) ?? 0;
        if (poleHeight < Math.max(atr * 2.2, poleFrom.price * 0.08)) continue;

        const geometry =
          0.3 * engine.bandScore(poleLog, poleNeed, Math.log(1.8), poleNeed + 0.02, Math.log(1.45)) +
          0.24 * clamp01(1 - retrace / FLAG_RETRACE_MAX) +
          0.22 * clamp01(1 - flagRange / (poleLog * 0.55)) +
          0.14 * clamp01(1 - slopeGap / 0.012) +
          0.1 * (flagVol <= poleVol * 0.75 ? 1 : 0.7);
        const recency = engine.recencyScore(bars.length, flagEnd, lookback);
        const score = engine.composeScore(geometry, volume.score, recency);

        const upperLine = sampleStraight(bars, flagStart, last, upper);
        const lowerLine = sampleStraight(bars, flagStart, last, lower);
        const poleLine: PatternPoint[] = [
          { time: bars[poleFrom.index]!.time, price: poleFrom.price },
          { time: bars[poleTo.index]!.time, price: poleTo.price },
        ];
        const contour = engine.uniqueTimes([...poleLine, ...upperLine, ...lowerLine]);
        const flagPivots = [
          engine.pivotAt(bars, poleFrom.index, poleFrom.price, bull ? "low" : "high"),
          engine.pivotAt(bars, poleTo.index, poleTo.price, bull ? "high" : "low"),
          engine.pivotAt(bars, upperHigh.index, upperHigh.price, "high"),
          engine.pivotAt(bars, lowerLow.index, lowerLow.price, "low"),
        ];

        found.push(
          engine.finishPattern({
            kind: bull ? "bull-flag" : "bear-flag",
            status,
            score,
            fit: { geometry, volume: volume.score, recency },
            interval,
            pivots: flagPivots,
            contour,
            neckline: {
              start: { time: bars[flagStart]!.time, price: bull ? priceOn(upper, flagStart) : priceOn(lower, flagStart) },
              end: { time: bars[last]!.time, price: breakout },
              slope: 0,
            },
            breakout,
            invalidation,
            target,
            lastClose: bars[last]!.close,
            volumeNote: volume.note,
            startIndex: poleFrom.index,
            endIndex: last,
            completeIndex: flagEnd,
            bars,
            direction: bull ? "bullish" : "bearish",
            drawStyle: "straight",
            boundaries: [poleLine, upperLine, lowerLine],
            shapeFlags: flags,
          }),
        );
      }
    }
  }
  return found;
}

function findFlatBases(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  engine: PatternV2Engine,
  vol?: PatternVolContext,
): ChartPattern[] {
  const lookback = interval === "1wk" ? 60 : 200;
  const minSpan = interval === "1wk" ? 5 : 25;
  const maxSpan = interval === "1wk" ? 28 : 90;
  const found: ChartPattern[] = [];
  const last = bars.length - 1;
  const windowStart = Math.max(0, last - lookback);

  for (let start = windowStart; start <= last - minSpan; start++) {
    for (let complete = start + minSpan; complete <= Math.min(last, start + maxSpan); complete++) {
      if (bars.length - 1 - start > lookback) continue;
      const high = extremeBar(bars, start, complete, "high");
      const low = extremeBar(bars, start, complete, "low");
      if (!high || !low || !(high.price > 0) || !(low.price > 0)) continue;
      const depth = safeLog(high.price) - safeLog(low.price);
      const linearDepth = (high.price - low.price) / high.price;
      const maxFlatDepth = vol?.maxFlatDepth ?? 0.22;
      const maxFlatLog = Math.log(1 / Math.max(1e-9, 1 - maxFlatDepth));
      if (depth < FLAT_BASE_MIN_LOG || linearDepth > maxFlatDepth || depth > Math.max(FLAT_BASE_MAX_LOG, maxFlatLog)) continue;

      const upper = flatLine(start, high.price);
      const lower = flatLine(start, low.price);
      const windowHighs = pivotsIn(pivots, start, complete, "high");
      const windowLows = pivotsIn(pivots, start, complete, "low");
      const highTouches = Math.max(
        countTouches(windowHighs, upper, TOUCH_LOG),
        bars.filter((bar, i) => i >= start && i <= complete && logGap(bar.high, high.price) <= TOUCH_LOG).length >= 2 ? 2 : 0,
      );
      const lowTouches = Math.max(
        countTouches(windowLows, lower, TOUCH_LOG),
        bars.filter((bar, i) => i >= start && i <= complete && logGap(bar.low, low.price) <= TOUCH_LOG).length >= 2 ? 2 : 0,
      );
      if (highTouches < 2 || lowTouches < 2) continue;
      if (!barsStayInside(bars, start, complete, upper, lower)) continue;

      const firstHalfHigh = extremeBar(bars, start, Math.round((start + complete) / 2), "high");
      const secondHalfHigh = extremeBar(bars, Math.round((start + complete) / 2), complete, "high");
      const firstHalfLow = extremeBar(bars, start, Math.round((start + complete) / 2), "low");
      const secondHalfLow = extremeBar(bars, Math.round((start + complete) / 2), complete, "low");
      if (!firstHalfHigh || !secondHalfHigh || !firstHalfLow || !secondHalfLow) continue;
      if (logGap(firstHalfHigh.price, secondHalfHigh.price) > FLAT_LOG) continue;
      if (logGap(firstHalfLow.price, secondHalfLow.price) > FLAT_LOG) continue;
      if (secondHalfLow.price > firstHalfLow.price * 1.035 && logGap(firstHalfHigh.price, secondHalfHigh.price) <= FLAT_LOG) {
        continue;
      }
      if (secondHalfHigh.price < firstHalfHigh.price * 0.965 && logGap(firstHalfLow.price, secondHalfLow.price) <= FLAT_LOG) {
        continue;
      }
      if (secondHalfHigh.price < firstHalfHigh.price * 0.97 && secondHalfLow.price > firstHalfLow.price * 1.03) continue;
      if (windowHighs.length < 3 || windowLows.length < 3) continue;

      const priorVol = engine.avgVolume(bars, Math.max(0, start - minSpan), start);
      const baseVol = engine.avgVolume(bars, start, complete);
      if (!(priorVol > 0 && baseVol > 0 && baseVol <= priorVol * 0.88)) continue;

      const resistNow = high.price;
      const supportNow = low.price;
      const upBreak = engine.firstCloseBeyond(bars, complete, resistNow, "above");
      const downBreak = engine.firstCloseBeyond(bars, complete, supportNow, "below");
      let direction: PatternDirection;
      let status: PatternStatus;
      let breakout: number;
      let invalidation: number;
      let triggerIndex: number | null;
      if (upBreak != null && (downBreak == null || upBreak <= downBreak)) {
        direction = "bullish";
        breakout = resistNow;
        invalidation = supportNow;
        triggerIndex = upBreak;
        status = "triggered";
      } else if (downBreak != null) {
        direction = "bearish";
        breakout = supportNow;
        invalidation = resistNow;
        triggerIndex = downBreak;
        status = "triggered";
      } else {
        direction = "neutral";
        breakout = resistNow;
        invalidation = supportNow;
        triggerIndex = null;
        status = "forming";
      }
      const soft: Array<string | null> = [];
      if (triggerIndex == null && status === "forming") {
        const stale = staleFlag(interval, bars.length, complete);
        if (stale) soft.push(stale);
      }

      const height = high.price - low.price;
      const target = direction === "bearish" ? breakout - height : breakout + height;
      const volume = engine.volumeCheck(bars, {
        dryFrom: start,
        dryTo: complete,
        baseFrom: Math.max(0, start - minSpan),
        baseTo: start,
        breakoutIndex: triggerIndex,
      });
      soft.push(...volumeFlags(volume));
      const flags = uniqueFlags(soft);

      const atr = atrs[complete] ?? engine.firstFinite(atrs) ?? 0;
      if (height < Math.max(atr * 1.1, low.price * 0.035)) continue;

      const geometry =
        0.3 * engine.bandScore(depth, FLAT_BASE_MIN_LOG, Math.max(FLAT_BASE_MAX_LOG, maxFlatLog), Math.log(1.06), Math.log(1.16)) +
        0.24 * clamp01((highTouches + lowTouches - 3) / 3) +
        0.22 * clamp01(1 - logGap(firstHalfHigh.price, secondHalfHigh.price) / FLAT_LOG) +
        0.14 * clamp01(1 - logGap(firstHalfLow.price, secondHalfLow.price) / FLAT_LOG) +
        0.1 * clamp01((complete - start) / maxSpan);
      const recency = engine.recencyScore(bars.length, complete, lookback);
      const score = engine.composeScore(geometry, volume.score, recency);

      const upperLine = sampleStraight(bars, start, last, upper);
      const lowerLine = sampleStraight(bars, start, last, lower);
      const contour = engine.uniqueTimes([...upperLine, ...lowerLine]);
      const basePivots = [
        engine.pivotAt(bars, high.index, high.price, "high"),
        engine.pivotAt(bars, low.index, low.price, "low"),
      ];

      found.push(
        engine.finishPattern({
          kind: "flat-base",
          status,
          score,
          fit: { geometry, volume: volume.score, recency },
          interval,
          pivots: basePivots,
          contour,
          neckline: {
            start: { time: bars[start]!.time, price: direction === "bearish" ? supportNow : resistNow },
            end: { time: bars[last]!.time, price: breakout },
            slope: 0,
          },
          breakout,
          invalidation,
          target,
          lastClose: bars[last]!.close,
          volumeNote: volume.note,
          startIndex: start,
          endIndex: last,
          completeIndex: complete,
          bars,
          direction,
          drawStyle: "straight",
          boundaries: [upperLine, lowerLine],
          shapeFlags: flags,
        }),
      );
    }
  }
  return found;
}
