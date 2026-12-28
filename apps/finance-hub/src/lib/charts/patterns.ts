/**
 * Deterministic chart-pattern detector for daily and weekly candles.
 * Pure TypeScript: no network, no LLM, JSON-serializable results so the same
 * model can later ride the phone-charts bundle.
 */

import type { ChartCandle, ChartInterval, ChartTime } from "@/lib/charts/types";
import { findV2Patterns, type PatternV2Engine } from "@/lib/charts/patternsV2";

export const PATTERN_MIN_SCORE = 0.78;
/** Kept as an alias so older imports still see the shared high-confidence floor. */
export const PATTERN_MIN_SCORE_CUP_HS = PATTERN_MIN_SCORE;
export const PATTERN_MAX_RESULTS = 3;
/** Chart stepper can cycle this many distinct interpretations, including cross-kind overlaps. */
export const PATTERN_MAX_CANDIDATES = 8;
/** Hard cap on linear cup depth after ATR% scaling. */
export const CUP_MAX_DEPTH = 0.6;
/** Close-based handle pullback hard cap. ATR% may tighten this, never loosen past 35%. */
export const CUP_MAX_HANDLE = 0.35;
/** Upper bound of the ATR%-scaled rim / peak / shoulder alignment tolerance. */
export const CUP_MAX_RIM_GAP = 0.06;
export const HS_MAX_SHOULDER_GAP = 0.06;
export const HS_MAX_NECK_SLOPE = 0.38;
export const PATTERN_ATR_PERIOD = 14;
export const PATTERN_ZIGZAG_ATR_MULT = 2.15;
/** 1.0-beta daily ATR% baseline used to scale amplitude gates. */
export const PATTERN_ATR_BASE_1D = 0.015;
/** 1.0-beta weekly ATR% baseline used to scale amplitude gates. */
export const PATTERN_ATR_BASE_1WK = 0.035;
export const PATTERN_VOL_K_MIN = 1;
export const PATTERN_VOL_K_MAX = 2.5;
export const PATTERN_MARKET_VOL_REGIME = 1.35;
export const CUP_WICK_LOG_FLOOR = 0.35;
export const CUP_LOG_POS_DEFAULT = 0.5;
export const CUP_LOG_POS_FLOOR = 0.4;
export const CUP_HANDLE_CUP_DEPTH_RATIO = 0.7;
export const CUP_HANDLE_CUP_BARS_RATIO = 0.5;
export const CUP_PRIOR_UPTREND = 0.3;
export const CUP_DEEP_HANDLE = 0.2;
/** How the detector mixes Pattern Fit. These weights are the scoring recipe, not a win rate. */
export const PATTERN_FIT_GEOMETRY_WEIGHT = 0.68;
export const PATTERN_FIT_VOLUME_WEIGHT = 0.2;
export const PATTERN_FIT_RECENCY_WEIGHT = 0.12;
/** Fresh-signal window: last 5 daily bars, last 2 weekly bars. */
export const PATTERN_FRESH_BARS_1D = 5;
export const PATTERN_FRESH_BARS_1WK = 2;
/**
 * Cached `chart_pattern_state` rows store this version. Bump when a payload
 * change (such as Cup & Handle decision metadata, shape-first flags, or a third kept formation) must force a rescan.
 */
export const PATTERN_DETECTOR_VERSION = 5;
/** Structural cup-depth floor. Textbook O'Neil bases start near 12%; quieter cups can be a bit shallower. */
export const CUP_STRUCTURAL_MIN_DEPTH = 0.08;
/** Structural cup-depth ceiling. High-beta weekly bases may run past 60%; 70%+ is no longer a cup. */
export const CUP_STRUCTURAL_MAX_DEPTH = 0.72;
/** Quiet-name handle hard cap. High-beta handles may stretch toward 42%. */
export const CUP_STRUCTURAL_MAX_HANDLE_QUIET = 0.28;
export const CUP_STRUCTURAL_MAX_HANDLE_HIGH_BETA = 0.42;
/** Weekly bases may run 18–24 months (~75–105 weekly bars). */
export const CUP_MAX_WEEKLY_BARS = 105;
export const CUP_MAX_DAILY_BARS = 420;

export type PatternFitParts = {
  geometry: number;
  volume: number;
  recency: number;
};

export type PatternInterval = "1d" | "1wk";
export type PatternKind =
  | "cup-handle"
  | "head-shoulders"
  | "inverse-head-shoulders"
  | "double-top"
  | "double-bottom"
  | "ascending-triangle"
  | "descending-triangle"
  | "symmetrical-triangle"
  | "bull-flag"
  | "bear-flag"
  | "flat-base";
export type PatternStatus = "developing" | "forming" | "triggered";
export type PatternStage = PatternStatus;
export type PatternConfidence = "high" | "medium" | "low";
export type PatternPivotKind = "high" | "low";
export type PatternDirection = "bullish" | "bearish" | "neutral";
export type PatternDrawStyle = "smooth" | "straight";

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

export type CupHandleAnchor = {
  time: ChartTime;
  price: number;
};

export type CupHandleMeta = {
  leftRim: CupHandleAnchor;
  cupLow: CupHandleAnchor & { depthPct: number };
  rightRim: CupHandleAnchor;
  handleLow: CupHandleAnchor & { pullbackPct: number };
  handleRecovery?: CupHandleAnchor;
  baseDuration: {
    months: number;
    start: ChartTime;
    end: ChartTime;
    label: string;
  };
  notes: string[];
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
  /** Geometry, volume, and recency parts that compose `score`. */
  fit?: PatternFitParts;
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
  /** True when any close after completion has already reached or passed the measured-move target. */
  targetReached: boolean;
  /** Date of the first close that reached the measured-move target. */
  targetReachedTime: ChartTime | null;
  /** True when any bar after completion closed beyond invalidation. */
  invalidatedAfter: boolean;
  /** Date of the first close beyond invalidation. */
  invalidatedTime: ChartTime | null;
  /** Active trigger inside the fresh-signal window. */
  freshSignal: boolean;
  /** Bars since the first breakout close. Null when the pattern has not triggered. */
  barsSinceTrigger: number | null;
  volumeNote: string | null;
  startIndex: number;
  endIndex: number;
  startTime: ChartTime;
  endTime: ChartTime;
  /** Breakout bias. Neutral while a two-sided v2 coil or box is still forming. */
  direction?: PatternDirection;
  /** Straight-edged formations stroke polylines. Cup & Handle stays curved. */
  drawStyle?: PatternDrawStyle;
  /** Upper and lower boundary polylines for triangles, flags, and boxes. */
  boundaries?: PatternPoint[][];
  /** Optional log-space contraction arc, used on VCP / symmetrical coils. */
  contractionArc?: PatternPoint[];
  /** Same lifecycle as `status`. Present so later readers can key off stage. */
  stage?: PatternStage;
  /** Plain-English next step while a developing setup is still incomplete. */
  nextHint?: string | null;
  /** Shared volatility scale `k` used for amplitude gates. Optional for older payloads. */
  volatilityScale?: number;
  /** 14-bar ATR% on this chart's timeframe. Optional for older payloads. */
  atrPct?: number;
  /** Cup & Handle decision metadata: rims, cup low, handle, duration, textbook-vs-stretched notes. */
  cupHandle?: CupHandleMeta;
  /** Human-readable secondary-gate notes. Structural geometry still had to pass. */
  shapeFlags?: string[];
};

export type PatternDetectOptions = {
  /** Optional SPY (or other market) 14-bar ATR% on the same timeframe. Omitted callers stay single-ticker pure. */
  marketAtrPct?: number;
  /** Daily candles used to stamp the actual session date of weekly Cup & Handle extremes. */
  dailyCandles?: readonly ChartCandle[];
};

export type PatternVolContext = {
  atrPct: number;
  atrPctWeekly: number;
  k: number;
  alignTol: number;
  maxHandle: number;
  minCupDepth: number;
  maxCupDepth: number;
  minLogPos: number;
  maxFlagRetrace: number;
  maxFlatDepth: number;
};

const KIND_LABEL: Record<PatternKind, string> = {
  "cup-handle": "Cup & Handle",
  "head-shoulders": "Head & Shoulders",
  "inverse-head-shoulders": "Inverse H&S",
  "double-top": "Double Top",
  "double-bottom": "Double Bottom",
  "ascending-triangle": "Ascending Triangle",
  "descending-triangle": "Descending Triangle",
  "symmetrical-triangle": "Symmetrical Triangle",
  "bull-flag": "Bull Flag",
  "bear-flag": "Bear Flag",
  "flat-base": "Flat Base",
};

export const PATTERN_KINDS: readonly PatternKind[] = [
  "cup-handle",
  "head-shoulders",
  "inverse-head-shoulders",
  "double-top",
  "double-bottom",
  "ascending-triangle",
  "descending-triangle",
  "symmetrical-triangle",
  "bull-flag",
  "bear-flag",
  "flat-base",
];

export function isPatternKind(value: unknown): value is PatternKind {
  return typeof value === "string" && (PATTERN_KINDS as readonly string[]).includes(value);
}

export function isStraightEdgedPattern(kind: PatternKind): boolean {
  return kind !== "cup-handle";
}

export function isBidirectionalPattern(kind: PatternKind): boolean {
  return kind === "symmetrical-triangle" || kind === "flat-base";
}

export function isPatternInterval(interval: ChartInterval): interval is PatternInterval {
  return interval === "1d" || interval === "1wk";
}

export function patternLabel(kind: PatternKind): string {
  return KIND_LABEL[kind];
}

export function isBearishPattern(kind: PatternKind): boolean {
  return kind === "head-shoulders" || kind === "double-top" || kind === "descending-triangle" || kind === "bear-flag";
}

export function patternDirection(
  pattern: Pick<ChartPattern, "kind" | "direction" | "status" | "target" | "breakout">,
): PatternDirection {
  if (pattern.direction === "bullish" || pattern.direction === "bearish" || pattern.direction === "neutral") {
    return pattern.direction;
  }
  if (isBidirectionalPattern(pattern.kind) && pattern.status !== "triggered") return "neutral";
  if (isBearishPattern(pattern.kind)) return "bearish";
  if (pattern.target < pattern.breakout) return "bearish";
  return "bullish";
}

export function patternIsBearish(
  pattern: Pick<ChartPattern, "kind" | "direction" | "status" | "target" | "breakout">,
): boolean {
  return patternDirection(pattern) === "bearish";
}

/** Projected measured-move percent from the neckline or rim, independent of the latest close. */
export function projectedTargetPct(breakout: number, target: number): number {
  if (!(breakout > 0) || !Number.isFinite(target)) return 0;
  return ((target - breakout) / breakout) * 100;
}

export function hasReachedTarget(kind: PatternKind, close: number, target: number, breakout?: number): boolean {
  if (!Number.isFinite(close) || !Number.isFinite(target)) return false;
  const bearish =
    typeof breakout === "number" && Number.isFinite(breakout) ? target < breakout : isBearishPattern(kind);
  return bearish ? close <= target : close >= target;
}

export function patternTargetText(pattern: Pick<ChartPattern, "target" | "targetPct" | "targetReached">): string {
  if (pattern.targetReached) return `Target $${pattern.target.toFixed(2)} (reached)`;
  const pct = `${pattern.targetPct >= 0 ? "+" : ""}${pattern.targetPct.toFixed(1)}%`;
  return `Target ${pct}`;
}

export function patternIsHistorical(pattern: Pick<ChartPattern, "invalidatedAfter" | "targetReached">): boolean {
  return Boolean(pattern.invalidatedAfter || pattern.targetReached);
}

export function patternBadgeLabel(pattern: ChartPattern): string {
  if (pattern.invalidatedAfter) return `${patternLabel(pattern.kind)} · Broke Inv (Historical)`;
  if (pattern.targetReached) return `${patternLabel(pattern.kind)} · Target Hit (Historical)`;
  const status = pattern.status === "triggered" ? "Triggered" : pattern.status === "developing" ? "Developing" : "Forming";
  return `${patternLabel(pattern.kind)} · ${status}`;
}

export function patternFreshWindow(interval: PatternInterval): number {
  return interval === "1wk" ? PATTERN_FRESH_BARS_1WK : PATTERN_FRESH_BARS_1D;
}

export function patternReadout(pattern: ChartPattern): string {
  const volume = pattern.volumeNote ? ` · ${pattern.volumeNote}` : "";
  return `${patternBadgeLabel(pattern)} · ${patternTargetText(pattern)}${volume}`;
}

export function patternMinScore(): number {
  return PATTERN_MIN_SCORE;
}

export function confidenceTier(score: number, kind?: PatternKind): PatternConfidence {
  const floor = kind ? patternMinScore() : PATTERN_MIN_SCORE;
  if (score >= floor) return "high";
  if (score >= 0.62) return "medium";
  return "low";
}

function clearsFamilyGate(pattern: Pick<ChartPattern, "kind" | "score" | "confidence">): boolean {
  if (pattern.kind === "cup-handle") {
    return pattern.score >= patternMinScore() && pattern.confidence === "high";
  }
  return Number.isFinite(pattern.score);
}

function clearsShapeFirstFloor(pattern: Pick<ChartPattern, "kind" | "score" | "fit" | "shapeFlags" | "status">): boolean {
  if (pattern.kind === "cup-handle") {
    return pattern.score >= patternMinScore();
  }
  if (pattern.status === "developing") {
    const volume = pattern.fit?.volume ?? 0;
    if (volume < 0.5 && pattern.score < 0.78) return false;
    return (pattern.fit?.geometry ?? 0) >= 0.5 && pattern.score >= 0.62;
  }
  const geometry = pattern.fit?.geometry ?? 0;
  const volume = pattern.fit?.volume ?? 0;
  if (geometry < 0.5) return false;
  if (volume < 0.5 && pattern.score < 0.78) return false;
  return pattern.score >= 0.72;
}

export function staleShapeFlag(interval: PatternInterval, barCount: number, completeIndex: number): string | null {
  const age = barCount - 1 - completeIndex;
  const cutoff = interval === "1wk" ? 8 : 28;
  if (age <= cutoff) return null;
  const weeks = interval === "1wk" ? age : Math.max(1, Math.round(age / 5));
  return `Stale: ${weeks} weeks since completion`;
}

export function volumeShapeFlags(volume: { confirmed: boolean }): string[] {
  return volume.confirmed ? [] : ["Volume not confirmed"];
}

export function uniqueShapeFlags(flags: readonly (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const flag of flags) {
    if (!flag || out.includes(flag)) continue;
    out.push(flag);
  }
  return out;
}

/** JSON round-trip helper for a later phone-charts sync. Cups still drop below the family floor. */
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

export function patternAtrBase(interval: PatternInterval): number {
  return interval === "1wk" ? PATTERN_ATR_BASE_1WK : PATTERN_ATR_BASE_1D;
}

export function atr14PctFromCandles(candles: readonly ChartCandle[]): number {
  const bars = sanitizeCandles(candles);
  if (bars.length < PATTERN_ATR_PERIOD) return 0;
  const atrs = wilderAtr(bars, PATTERN_ATR_PERIOD);
  for (let i = bars.length - 1; i >= 0; i--) {
    const atr = atrs[i];
    const close = bars[i]!.close;
    if (atr != null && Number.isFinite(atr) && atr > 0 && close > 0) return atr / close;
  }
  return 0;
}

export function weeklyEquivalentAtrPct(atrPct: number, interval: PatternInterval): number {
  if (!(atrPct > 0) || !Number.isFinite(atrPct)) return 0;
  return interval === "1wk" ? atrPct : atrPct * Math.sqrt(5);
}

export function clampRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Shared volatility scale `k`. Floors at 1 so quiet names keep textbook amplitude, caps at 2.5. */
export function volatilityScaleK(
  atrPct: number,
  interval: PatternInterval,
  marketAtrPct?: number,
): number {
  const base = patternAtrBase(interval);
  const vStock = base > 0 && atrPct > 0 ? atrPct / base : 1;
  let k = clampRange(vStock, PATTERN_VOL_K_MIN, PATTERN_VOL_K_MAX);
  if (typeof marketAtrPct === "number" && Number.isFinite(marketAtrPct) && marketAtrPct > 0 && base > 0) {
    const vMkt = marketAtrPct / base;
    if (vMkt > PATTERN_MARKET_VOL_REGIME) {
      k = clampRange(0.75 * vStock + 0.25 * Math.max(1, vMkt), PATTERN_VOL_K_MIN, PATTERN_VOL_K_MAX);
    }
  }
  return k;
}

export function cupMinLogPos(k: number): number {
  if (!(k > 1.25)) return CUP_LOG_POS_DEFAULT;
  return Math.max(CUP_LOG_POS_FLOOR, CUP_LOG_POS_DEFAULT - 0.08 * (k - 1));
}

export function patternAlignTolerance(atrPct: number): number {
  return clampRange(0.5 * Math.max(0, atrPct), 0.02, 0.06);
}

export function patternVolatilityContext(
  candles: readonly ChartCandle[],
  interval: PatternInterval,
  options?: PatternDetectOptions,
): PatternVolContext {
  const atrPct = atr14PctFromCandles(candles);
  const atrPctWeekly = weeklyEquivalentAtrPct(atrPct, interval);
  const k = volatilityScaleK(atrPct, interval, options?.marketAtrPct);
  return {
    atrPct,
    atrPctWeekly,
    k,
    alignTol: patternAlignTolerance(atrPct),
    maxHandle: Math.min(CUP_MAX_HANDLE, Math.max(0.15, 3 * atrPct)),
    minCupDepth: Math.max(0.12, 1.5 * atrPct),
    maxCupDepth: Math.min(CUP_MAX_DEPTH, Math.max(0.35, 5 * atrPctWeekly)),
    minLogPos: cupMinLogPos(k),
    maxFlagRetrace: Math.min(0.25, Math.max(0.12, 2.2 * atrPct)),
    maxFlatDepth: Math.min(0.22, Math.max(0.15, 1.8 * atrPctWeekly)),
  };
}

function stampPatternVol(pattern: ChartPattern, vol: PatternVolContext): ChartPattern {
  return {
    ...pattern,
    volatilityScale: round4(vol.k),
    atrPct: round4(vol.atrPct),
  };
}

function rankPatternCandidates(patterns: readonly ChartPattern[]): ChartPattern[] {
  return [...patterns].sort(
    (a, b) => patternKeepRank(b) - patternKeepRank(a) || b.score - a.score || b.endIndex - a.endIndex,
  );
}

function collectPatternDetection(
  candles: readonly ChartCandle[],
  interval: ChartInterval,
  options?: PatternDetectOptions,
): { complete: ChartPattern[]; developing: ChartPattern[]; vol: PatternVolContext } | null {
  if (!isPatternInterval(interval)) return null;
  const bars = sanitizeCandles(candles);
  const minBars = interval === "1wk" ? 24 : 80;
  if (bars.length < minBars) return null;

  const vol = patternVolatilityContext(bars, interval, options);
  const atrs = wilderAtr(bars, PATTERN_ATR_PERIOD);
  const pivots = atrSwingPivots(bars, atrs, PATTERN_ZIGZAG_ATR_MULT);
  const v1 =
    pivots.length < 3
      ? []
      : [
          ...findCupHandles(bars, pivots, atrs, interval, vol),
          ...findHeadShoulders(bars, pivots, atrs, interval, false, vol),
          ...findHeadShoulders(bars, pivots, atrs, interval, true, vol),
          ...findDoubles(bars, pivots, atrs, interval, false, vol),
          ...findDoubles(bars, pivots, atrs, interval, true, vol),
        ];
  const complete = [...v1, ...findV2Patterns(bars, pivots, atrs, interval, patternV2Engine(), vol)].filter(
    (pattern) => clearsFamilyGate(pattern) && clearsShapeFirstFloor(pattern),
  );
  const developing = findDevelopingPatterns(bars, pivots, atrs, interval, vol).filter(
    (pattern) => clearsFamilyGate(pattern) && clearsShapeFirstFloor(pattern),
  );
  return { complete, developing, vol };
}

function stampDetectedPattern(
  pattern: ChartPattern,
  vol: PatternVolContext,
  interval: ChartInterval,
  options?: PatternDetectOptions,
): ChartPattern {
  if (!isPatternInterval(interval)) return stampPatternVol(pattern, vol);
  return stampCupHandleDailyDates(stampPatternVol(pattern, vol), interval, options?.dailyCandles);
}

export function detectChartPatterns(
  candles: readonly ChartCandle[],
  interval: ChartInterval,
  options?: PatternDetectOptions,
): ChartPattern[] {
  const collected = collectPatternDetection(candles, interval, options);
  if (!collected) return [];
  const developing = collected.developing.filter(
    (pattern) => !collected.complete.some((other) => overlaps(pattern, other)),
  );
  const candidates = rankPatternCandidates([...collected.complete, ...developing]);
  return pickNonOverlapping(candidates, PATTERN_MAX_RESULTS).map((pattern) =>
    stampDetectedPattern(pattern, collected.vol, interval, options),
  );
}

/**
 * Distinct chart-stepper candidates. Same-kind overlapping duplicates collapse
 * to the highest-ranked detection; overlapping interpretations of different
 * kinds stay available so the chart can cycle them one at a time.
 */
export function detectChartPatternCandidates(
  candles: readonly ChartCandle[],
  interval: ChartInterval,
  options?: PatternDetectOptions,
): ChartPattern[] {
  const collected = collectPatternDetection(candles, interval, options);
  if (!collected) return [];
  const ranked = rankPatternCandidates([...collected.complete, ...collected.developing]);
  return pickDistinctPatternCandidates(ranked, PATTERN_MAX_CANDIDATES).map((pattern) =>
    stampDetectedPattern(pattern, collected.vol, interval, options),
  );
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
  vol: PatternVolContext,
): ChartPattern[] {
  const minCup = interval === "1wk" ? 16 : 35;
  const maxCup = interval === "1wk" ? CUP_MAX_WEEKLY_BARS : CUP_MAX_DAILY_BARS;
  const minHandle = interval === "1wk" ? 2 : 5;
  const maxHandle = interval === "1wk" ? 18 : 45;
  const lookback = interval === "1wk" ? 130 : 420;
  const found: ChartPattern[] = [];
  const highs = interval === "1wk" ? cupHighCandidates(bars, pivots, 1) : pivots.filter((pivot) => pivot.kind === "high");

  for (let i = 0; i < highs.length; i++) {
    const left = highs[i]!;
    if (bars.length - 1 - left.index > lookback) continue;
    if (!priorUptrendSoftOk(bars, left.index, left.price, vol.atrPct)) continue;
    for (let j = i + 1; j < highs.length; j++) {
      const right = highs[j]!;
      const cupBars = right.index - left.index;
      if (cupBars < minCup) continue;
      if (cupBars > maxCup) break;

      const rim = (left.price + right.price) / 2;
      if (!(rim > 0)) continue;
      const rimTol = Math.max(0.05, vol.alignTol + 0.02);
      if (barsExceedRim(bars, left.index, right.index, rim, rimTol)) continue;

      const cup = lowestBarBetween(bars, left.index, right.index);
      if (!cup || !(cup.price > 0) || cup.price >= rim) continue;
      const depthPct = (rim - cup.price) / rim;
      if (depthPct < CUP_STRUCTURAL_MIN_DEPTH || depthPct > CUP_STRUCTURAL_MAX_DEPTH) continue;
      if (interval === "1d" && (depthPct < vol.minCupDepth || depthPct > Math.max(vol.maxCupDepth, 0.6))) continue;

      const rimGap = Math.abs(left.price - right.price) / rim;
      if (rimGap > (interval === "1wk" ? 0.08 : Math.max(vol.alignTol, 0.06))) continue;
      if (interval === "1wk" && laterComparableLeftRim(bars, left.index, cup.index, right.price)) continue;

      const troughPos = (cup.index - left.index) / cupBars;
      if (troughPos < 0.2 || troughPos > 0.8) continue;
      if (!leftRimIsCupPeak(bars, left.index, cup.index)) continue;
      if (!cupIsRounded(bars, left.index, cup.index, right.index, rim, cup.price)) continue;
      if (cupDescentIsCliff(bars, left.index, cup.index, rim, cup.price)) continue;
      if (cupLateDropIsV(bars, cup.index, rim, cup.price, interval)) continue;

      const handleWindowEnd = Math.min(bars.length - 1, right.index + Math.min(maxHandle, Math.max(minHandle, Math.round(CUP_HANDLE_CUP_BARS_RATIO * cupBars))));
      if (handleWindowEnd - right.index < minHandle) continue;
      const handleLow = lowestLowPivot(bars, right.index, handleWindowEnd);
      if (!handleLow) continue;
      const handleBars = handleLow.index - right.index;
      if (handleBars < minHandle || handleBars > CUP_HANDLE_CUP_BARS_RATIO * cupBars) continue;

      const handleDepth = (right.price - handleLow.price) / right.price;
      const maxHandleHard = vol.k >= 1.8 ? CUP_STRUCTURAL_MAX_HANDLE_HIGH_BETA : CUP_STRUCTURAL_MAX_HANDLE_QUIET;
      if (handleDepth < (interval === "1wk" ? 0.05 : 0.025) || handleDepth > maxHandleHard) continue;
      if (handleDepth > CUP_HANDLE_CUP_DEPTH_RATIO * depthPct + 0.04) continue;
      const logSpan = safeLog(rim) - safeLog(cup.price);
      if (!(logSpan > 0)) continue;
      const closeLogPos = (safeLog(handleLow.price) - safeLog(cup.price)) / logSpan;
      if (closeLogPos < Math.min(vol.minLogPos, 0.34)) continue;
      if (handleLow.price >= right.price) continue;
      const wickLow = bars[handleLow.index]!.low;
      const wickLogPos = (safeLog(wickLow) - safeLog(cup.price)) / logSpan;
      if (wickLogPos < CUP_WICK_LOG_FLOOR) continue;
      if (!handleHasRecovered(bars, handleLow.index, right.price, handleLow.price, handleDepth)) continue;
      if (!deepHandleRecovered(bars, right.index, handleLow.index, right.price, handleLow.price, handleDepth)) continue;

      const last = bars[bars.length - 1]!;
      const breakout = Math.max(left.price, right.price);
      const invalidation = handleLow.price;
      const triggerIndex = firstCloseBeyond(bars, handleLow.index, breakout, "above");
      const status: PatternStatus = triggerIndex != null || last.close > breakout ? "triggered" : "forming";
      const recoveredNearRim = last.close >= breakout * 0.94;
      if (
        triggerIndex == null &&
        status === "forming" &&
        !recoveredNearRim &&
        bars.length - 1 - handleLow.index > (interval === "1wk" ? 16 : 50)
      ) {
        continue;
      }

      const depth = breakout - cup.price;
      const target = breakout + depth;
      const volume = cupVolumeScore(bars, interval, {
        dryFrom: right.index,
        dryTo: handleLow.index,
        baseFrom: left.index,
        baseTo: right.index,
        breakoutIndex: triggerIndex,
      });
      if (interval === "1d" && !volume.confirmed) continue;

      const rounded = cupRoundnessScore(bars, left.index, cup.index, right.index, rim, cup.price);
      const geometry =
        0.26 * rounded +
        0.16 * cupDepthScore(depthPct) +
        0.16 * rimComparabilityScore(rimGap) +
        0.12 * (1 - Math.abs(troughPos - 0.5) / 0.3) +
        0.14 * cupHandleSoftScore(handleDepth, vol.k, vol.atrPct) +
        0.08 * handleLogPosScore(closeLogPos) +
        0.08 * cupDurationScore(cupBars, interval);
      const recency = recencyScore(bars.length, handleLow.index, lookback);
      const score = composeScore(geometry, volume.score, recency);
      if (score < patternMinScore()) continue;

      const recovery = handleRecoveryPoint(bars, handleLow.index, breakout);
      const contour = cupContour(bars, left, cup, right, handleLow, recovery);
      const cupHandle = buildCupHandleMeta({
        bars,
        left,
        cup,
        right,
        handleLow,
        recovery,
        depthPct,
        handleDepth,
        cupBars,
        interval,
        volumeNote: volume.note,
        closeLogPos,
      });
      found.push(
        finishPattern({
          kind: "cup-handle",
          status,
          score,
          fit: { geometry, volume: volume.score, recency },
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
          endIndex: Math.max(handleLow.index, bars.length - 1),
          completeIndex: handleLow.index,
          bars,
          cupHandle,
        }),
      );
    }
  }
  void atrs;
  return found;
}

function findHeadShoulders(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  inverse: boolean,
  vol: PatternVolContext,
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
    if (span < minSpan) continue;
    if (span > maxSpan) continue;

    const shoulderGap = logGap(ls.price, rs.price);
    const shoulderTol = vol.alignTol;
    if (shoulderGap > Math.log(1 + shoulderTol)) continue;

    const neckAtHead = interpolatePrice(n1, n2, head.index);
    const atr = atrs[head.index] ?? firstFinite(atrs) ?? 0;
    if (inverse) {
      if (!(head.price < ls.price && head.price < rs.price)) continue;
    } else if (!(head.price > ls.price && head.price > rs.price)) continue;

    const height = Math.abs(head.price - neckAtHead);
    const logHeight = Math.abs(safeLog(head.price) - safeLog(neckAtHead));
    const neckSlopePct = logHeight > 0 ? logGap(n2.price, n1.price) / logHeight : Number.POSITIVE_INFINITY;
    if (neckSlopePct > HS_MAX_NECK_SLOPE) continue;
    if (Math.abs(n1.index - ls.index) < 2 || Math.abs(rs.index - n2.index) < 2) continue;

    const last = bars[bars.length - 1]!;
    const neckNow = necklineAt(n1, n2, bars.length - 1);
    const invalidation = rs.price;
    const status: PatternStatus = inverse ? (last.close > neckNow ? "triggered" : "forming") : last.close < neckNow ? "triggered" : "forming";
    const target = inverse ? neckNow + height : neckNow - height;
    const triggerIndex = firstCloseBeyond(bars, rs.index, neckNow, inverse ? "above" : "below");
    if (triggerIndex == null && inverse && last.close < head.price) continue;
    if (triggerIndex == null && !inverse && last.close > head.price) continue;

    const breakout = neckNow;
    const volume = volumeCheck(bars, {
      dryFrom: n2.index,
      dryTo: rs.index,
      baseFrom: ls.index,
      baseTo: n2.index,
      breakoutIndex: triggerIndex,
    });

    const exceed = inverse
      ? logGap(Math.min(ls.price, rs.price), head.price)
      : logGap(head.price, Math.max(ls.price, rs.price));
    const prominenceNeed = Math.max(atr * 1.4, head.price * 0.04);
    const prominence = inverse ? neckAtHead - head.price : head.price - neckAtHead;
    const flags = uniqueShapeFlags([
      shoulderGap > Math.log(1 + shoulderTol) ? "Shoulder mismatch" : null,
      neckSlopePct > HS_MAX_NECK_SLOPE ? "Steep neckline" : null,
      exceed < Math.log(1.035) || prominence < prominenceNeed ? "Weak head prominence" : null,
      span > maxSpan ? `Long span: ${interval === "1wk" ? span : Math.max(1, Math.round(span / 5))} weeks` : null,
      triggerIndex == null && status === "forming" ? staleShapeFlag(interval, bars.length, rs.index) : null,
      ...volumeShapeFlags(volume),
    ]);
    const geometry = clamp01(
      0.3 * clamp01(1 - shoulderGap / Math.max(Math.log(1 + shoulderTol), 1e-9)) +
        0.28 * Math.min(1, exceed / Math.log(1.08)) +
        0.22 * clamp01(1 - Math.min(neckSlopePct, HS_MAX_NECK_SLOPE * 1.6) / (HS_MAX_NECK_SLOPE * 1.6)) +
        0.2 * symmetrySpan(ls.index, head.index, rs.index),
    );
    const recency = recencyScore(bars.length, rs.index, lookback);
    const score = composeScore(geometry, volume.score, recency);

    found.push(
      finishPattern({
        kind: inverse ? "inverse-head-shoulders" : "head-shoulders",
        status,
        score,
        fit: { geometry, volume: volume.score, recency },
        interval,
        pivots: [ls, n1, head, n2, rs],
        contour: shoulderContour(bars, [ls, n1, head, n2, rs]),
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
        completeIndex: rs.index,
        bars,
        shapeFlags: flags,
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
  vol: PatternVolContext,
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
    if (sep < minSep) continue;
    if (sep > maxSep) continue;

    const peak = bottom ? Math.min(a.price, b.price) : Math.max(a.price, b.price);
    const twinGap = logGap(a.price, b.price);
    const twinTol = vol.alignTol;
    if (bottom) {
      if (!(neck.price > a.price && neck.price > b.price)) continue;
    } else if (!(neck.price < a.price && neck.price < b.price)) continue;
    if (twinGap > Math.log(1 + twinTol)) continue;

    const height = Math.abs(peak - neck.price);
    const logHeight = logGap(peak, neck.price);
    if (logHeight < Math.log(1.06) || logHeight > Math.log(1.5)) continue;
    const atr = atrs[neck.index] ?? firstFinite(atrs) ?? 0;
    if (height < atr * 1.6) continue;

    const mid = (a.index + b.index) / 2;
    const midOff = Math.abs(neck.index - mid) / sep;
    if (midOff > 0.28) continue;

    const last = bars[bars.length - 1]!;
    const invalidation = bottom ? Math.min(a.price, b.price) : Math.max(a.price, b.price);
    const status: PatternStatus = bottom ? (last.close > neck.price ? "triggered" : "forming") : last.close < neck.price ? "triggered" : "forming";
    const target = bottom ? neck.price + height : neck.price - height;
    const triggerIndex = firstCloseBeyond(bars, b.index, neck.price, bottom ? "above" : "below");
    const volume = volumeCheck(bars, {
      dryFrom: neck.index,
      dryTo: b.index,
      baseFrom: a.index,
      baseTo: neck.index,
      breakoutIndex: triggerIndex,
    });

    const flags = uniqueShapeFlags([
      logHeight > Math.log(1.5) ? "Bounce exceeds 50% height cap" : null,
      twinGap > Math.log(1 + twinTol) ? "Uneven twins (Adam & Eve)" : null,
      midOff > 0.28 ? "Off-center middle peak" : null,
      sep > maxSep ? `Long span: ${interval === "1wk" ? sep : Math.max(1, Math.round(sep / 5))} weeks` : null,
      triggerIndex == null && status === "forming" ? staleShapeFlag(interval, bars.length, b.index) : null,
      ...volumeShapeFlags(volume),
    ]);
    const geometry = clamp01(
      0.38 * clamp01(1 - twinGap / Math.max(Math.log(1 + twinTol), 1e-9)) +
        0.27 * (bandScore(Math.min(logHeight, Math.log(1.5)), Math.log(1.06), Math.log(1.5), Math.log(1.09), Math.log(1.38)) || 0.4) +
        0.2 * clamp01(1 - midOff / 0.4) +
        0.15 * Math.min(1, height / Math.max(atr * 2.4, peak * 0.08)),
    );
    const recency = recencyScore(bars.length, b.index, lookback);
    const score = composeScore(geometry, volume.score, recency);

    found.push(
      finishPattern({
        kind: bottom ? "double-bottom" : "double-top",
        status,
        score,
        fit: { geometry, volume: volume.score, recency },
        interval,
        pivots: [a, neck, b],
        contour: doubleContour(bars, pivots, a, neck, b, bottom, status, neck.price),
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
        startIndex: doubleLeadIndex(bars, pivots, a, bottom),
        endIndex: Math.max(b.index, bars.length - 1),
        completeIndex: b.index,
        bars,
        shapeFlags: flags,
      }),
    );
  }
  return found;
}

function findDevelopingPatterns(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  vol: PatternVolContext,
): ChartPattern[] {
  if (pivots.length < 2) return [];
  return [
    ...findDevelopingCups(bars, pivots, atrs, interval, vol),
    ...findDevelopingShoulders(bars, pivots, atrs, interval, false),
    ...findDevelopingShoulders(bars, pivots, atrs, interval, true),
    ...findDevelopingDoubles(bars, pivots, atrs, interval, false, vol),
    ...findDevelopingDoubles(bars, pivots, atrs, interval, true, vol),
    ...findDevelopingCoils(bars, pivots, atrs, interval),
  ];
}

function findDevelopingCups(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  vol: PatternVolContext,
): ChartPattern[] {
  const minCup = interval === "1wk" ? 16 : 35;
  const maxCup = interval === "1wk" ? CUP_MAX_WEEKLY_BARS : CUP_MAX_DAILY_BARS;
  const minHandle = interval === "1wk" ? 2 : 5;
  const maxHandle = interval === "1wk" ? 18 : 45;
  const lookback = interval === "1wk" ? 130 : 420;
  const found: ChartPattern[] = [];
  const highs = interval === "1wk" ? cupHighCandidates(bars, pivots, 1) : pivots.filter((pivot) => pivot.kind === "high");
  const last = bars[bars.length - 1]!;

  for (let i = 0; i < highs.length; i++) {
    const left = highs[i]!;
    if (bars.length - 1 - left.index > lookback) continue;
    if (!priorUptrendSoftOk(bars, left.index, left.price, vol.atrPct)) continue;
    for (let j = i + 1; j < highs.length; j++) {
      const right = highs[j]!;
      const cupBars = right.index - left.index;
      if (cupBars < minCup) continue;
      if (cupBars > maxCup) break;
      const rim = (left.price + right.price) / 2;
      if (!(rim > 0)) continue;
      const rimTol = Math.max(0.05, vol.alignTol + 0.02);
      if (barsExceedRim(bars, left.index, right.index, rim, rimTol)) continue;
      const cup = lowestBarBetween(bars, left.index, right.index);
      if (!cup || !(cup.price > 0) || cup.price >= rim) continue;
      const depthPct = (rim - cup.price) / rim;
      if (depthPct < CUP_STRUCTURAL_MIN_DEPTH || depthPct > CUP_STRUCTURAL_MAX_DEPTH) continue;
      const rimGap = Math.abs(left.price - right.price) / rim;
      if (rimGap > 0.08) continue;
      if (laterComparableLeftRim(bars, left.index, cup.index, right.price)) continue;
      const troughPos = (cup.index - left.index) / cupBars;
      if (troughPos < 0.2 || troughPos > 0.8) continue;
      if (!leftRimIsCupPeak(bars, left.index, cup.index)) continue;
      if (!cupIsRounded(bars, left.index, cup.index, right.index, rim, cup.price)) continue;
      if (cupDescentIsCliff(bars, left.index, cup.index, rim, cup.price)) continue;
      if (cupLateDropIsV(bars, cup.index, rim, cup.price, interval)) continue;

      const barsAfter = bars.length - 1 - right.index;
      if (barsAfter < 1 || barsAfter > maxHandle) continue;
      if (barsAfter > CUP_HANDLE_CUP_BARS_RATIO * cupBars) continue;
      const handleLow = lowestLowPivot(bars, right.index, bars.length - 1);
      if (!handleLow) continue;
      const handleDepth = (right.price - handleLow.price) / right.price;
      const maxHandleHard = vol.k >= 1.8 ? CUP_STRUCTURAL_MAX_HANDLE_HIGH_BETA : CUP_STRUCTURAL_MAX_HANDLE_QUIET;
      const handleReady =
        barsAfter >= minHandle &&
        handleDepth >= 0.025 &&
        handleDepth <= maxHandleHard &&
        handleHasRecovered(bars, handleLow.index, right.price, handleLow.price, handleDepth);
      if (handleReady) continue;
      if (handleDepth > maxHandleHard) continue;
      if (handleDepth > 0 && handleDepth > CUP_HANDLE_CUP_DEPTH_RATIO * depthPct + 0.04) continue;
      if (handleLow.price >= right.price) continue;
      if (handleDepth > CUP_DEEP_HANDLE && last.close < handleLow.price + 0.5 * (right.price - handleLow.price) && last.close < right.price * 0.94) {
        continue;
      }
      const logSpan = safeLog(rim) - safeLog(cup.price);
      if (!(logSpan > 0)) continue;
      const closeLogPos = (safeLog(handleLow.price) - safeLog(cup.price)) / logSpan;
      if (closeLogPos < Math.min(vol.minLogPos, 0.34)) continue;
      if (last.close > Math.max(left.price, right.price)) continue;

      const breakout = Math.max(left.price, right.price);
      const invalidation = handleLow.price;
      const depth = breakout - cup.price;
      const target = breakout + depth;
      const volume = cupVolumeScore(bars, interval, {
        dryFrom: right.index,
        dryTo: bars.length - 1,
        baseFrom: left.index,
        baseTo: right.index,
        breakoutIndex: null,
      });
      if (interval === "1d" && !volume.confirmed) continue;
      const rounded = cupRoundnessScore(bars, left.index, cup.index, right.index, rim, cup.price);
      const geometry =
        0.26 * rounded +
        0.16 * cupDepthScore(depthPct) +
        0.16 * rimComparabilityScore(rimGap) +
        0.12 * (1 - Math.abs(troughPos - 0.5) / 0.3) +
        0.14 * (handleDepth > 0 ? cupHandleSoftScore(Math.max(handleDepth, 0.04), vol.k, vol.atrPct) : 0.7) +
        0.08 * handleLogPosScore(closeLogPos) +
        0.08 * cupDurationScore(cupBars, interval);
      const recency = recencyScore(bars.length, right.index, lookback);
      const score = composeScore(geometry, Math.max(volume.score, 0.62), recency);
      if (score < patternMinScore()) continue;
      const atr = atrs[right.index] ?? firstFinite(atrs) ?? 0;
      if (atr > 0 && right.price - last.close > atr * 4 && handleDepth > 0.2) continue;

      const recovery = handleRecoveryPoint(bars, handleLow.index, breakout);
      found.push(
        finishPattern({
          kind: "cup-handle",
          status: "developing",
          score,
          fit: { geometry, volume: Math.max(volume.score, 0.72), recency },
          interval,
          pivots: [left, cup, right, handleLow],
          contour: cupContour(bars, left, cup, right, handleLow, recovery),
          neckline: {
            start: { time: left.time, price: breakout },
            end: { time: last.time, price: breakout },
            slope: 0,
          },
          breakout,
          invalidation,
          target,
          lastClose: last.close,
          volumeNote: volume.note,
          startIndex: left.index,
          endIndex: bars.length - 1,
          completeIndex: bars.length - 1,
          bars,
          cupHandle: buildCupHandleMeta({
            bars,
            left,
            cup,
            right,
            handleLow,
            recovery,
            depthPct,
            handleDepth,
            cupBars,
            interval,
            volumeNote: volume.note,
            closeLogPos,
          }),
          nextHint: `The cup is in place and a handle is starting to form. Confirmation needs a quiet handle that holds the upper half of the cup, then a close above the rim at $${breakout.toFixed(2)}. The setup fails if price closes below the handle low at $${invalidation.toFixed(2)}.`,
        }),
      );
    }
  }
  return found;
}

function findDevelopingShoulders(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  inverse: boolean,
): ChartPattern[] {
  const lookback = interval === "1wk" ? 70 : 220;
  const minSpan = interval === "1wk" ? 6 : 20;
  const found: ChartPattern[] = [];
  const peakKind: PatternPivotKind = inverse ? "low" : "high";
  const neckKind: PatternPivotKind = inverse ? "high" : "low";
  const last = bars[bars.length - 1]!;

  for (let i = 0; i < pivots.length - 3; i++) {
    const ls = pivots[i]!;
    const n1 = pivots[i + 1]!;
    const head = pivots[i + 2]!;
    const n2 = pivots[i + 3]!;
    if (ls.kind !== peakKind || n1.kind !== neckKind || head.kind !== peakKind || n2.kind !== neckKind) continue;
    if (pivots[i + 4]?.kind === peakKind) continue;
    if (bars.length - 1 - ls.index > lookback) continue;
    if (n2.index - ls.index < minSpan) continue;
    if (inverse) {
      if (!(head.price < ls.price)) continue;
    } else if (!(head.price > ls.price)) continue;
    const neckAtHead = interpolatePrice(n1, n2, head.index);
    const atr = atrs[head.index] ?? firstFinite(atrs) ?? 0;
    if (inverse) {
      if (neckAtHead - head.price < Math.max(atr * 1.4, head.price * 0.04)) continue;
    } else if (head.price - neckAtHead < Math.max(atr * 1.4, head.price * 0.04)) continue;
    const height = Math.abs(head.price - neckAtHead);
    const logHeight = Math.abs(safeLog(head.price) - safeLog(neckAtHead));
    const neckSlopePct = logHeight > 0 ? logGap(n2.price, n1.price) / logHeight : Number.POSITIVE_INFINITY;
    if (neckSlopePct > HS_MAX_NECK_SLOPE * 1.6) continue;
    const neckNow = necklineAt(n1, n2, bars.length - 1);
    if (inverse ? last.close > neckNow : last.close < neckNow) continue;
    if (inverse ? last.close < head.price : last.close > head.price) continue;
    const pullingTowardShoulder = inverse ? last.close > n2.price : last.close < n2.price;
    if (!pullingTowardShoulder && bars.length - 1 - n2.index < 2) continue;
    const volume = volumeCheck(bars, {
      dryFrom: n2.index,
      dryTo: bars.length - 1,
      baseFrom: ls.index,
      baseTo: n2.index,
      breakoutIndex: null,
    });
    const breakout = neckNow;
    const invalidation = inverse ? Math.min(ls.price, last.low) : Math.max(ls.price, last.high);
    const target = inverse ? neckNow + height : neckNow - height;
    const flags = uniqueShapeFlags([
      neckSlopePct > HS_MAX_NECK_SLOPE ? "Steep neckline" : null,
      staleShapeFlag(interval, bars.length, n2.index),
      ...volumeShapeFlags(volume),
    ]);
    const geometry =
      0.34 * Math.min(1, (inverse ? logGap(ls.price, head.price) : logGap(head.price, ls.price)) / Math.log(1.08)) +
      0.33 * clamp01(1 - Math.min(neckSlopePct, HS_MAX_NECK_SLOPE * 1.6) / (HS_MAX_NECK_SLOPE * 1.6)) +
      0.33 * recencyScore(bars.length, n2.index, lookback);
    const recency = recencyScore(bars.length, n2.index, lookback);
    const score = composeScore(geometry, volume.score, recency);
    const shoulderHint = inverse
      ? `Left shoulder and head are in, and the right neckline is drawn. Watch for a right-shoulder low near $${ls.price.toFixed(2)} that holds above the head. Confirmation is a close above the neckline at $${breakout.toFixed(2)}. The setup fails if price closes back through the head at $${head.price.toFixed(2)}.`
      : `Left shoulder and head are in, and the right neckline is drawn. Watch for a right-shoulder high near $${ls.price.toFixed(2)} that stays below the head. Confirmation is a close below the neckline at $${breakout.toFixed(2)}. The setup fails if price closes back through the head at $${head.price.toFixed(2)}.`;

    found.push(
      finishPattern({
        kind: inverse ? "inverse-head-shoulders" : "head-shoulders",
        status: "developing",
        score,
        fit: { geometry, volume: volume.score, recency },
        interval,
        pivots: [ls, n1, head, n2],
        contour: shoulderContour(bars, [ls, n1, head, n2]),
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
        endIndex: bars.length - 1,
        completeIndex: bars.length - 1,
        bars,
        nextHint: shoulderHint,
        shapeFlags: flags,
      }),
    );
  }
  return found;
}

function findDevelopingDoubles(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
  bottom: boolean,
  vol: PatternVolContext,
): ChartPattern[] {
  const lookback = interval === "1wk" ? 60 : 200;
  const minSep = interval === "1wk" ? 4 : 12;
  const maxSep = interval === "1wk" ? 36 : 120;
  const found: ChartPattern[] = [];
  const peakKind: PatternPivotKind = bottom ? "low" : "high";
  const neckKind: PatternPivotKind = bottom ? "high" : "low";
  const last = bars[bars.length - 1]!;

  for (let i = 0; i < pivots.length - 1; i++) {
    const a = pivots[i]!;
    const neck = pivots[i + 1]!;
    if (a.kind !== peakKind || neck.kind !== neckKind) continue;
    if (pivots[i + 2]?.kind === peakKind) continue;
    if (bars.length - 1 - a.index > lookback) continue;
    const sep = bars.length - 1 - a.index;
    if (sep < minSep || sep > maxSep) continue;
    const height = Math.abs(a.price - neck.price);
    const logHeight = logGap(a.price, neck.price);
    if (logHeight < Math.log(1.06) || logHeight > Math.log(1.7)) continue;
    const atr = atrs[neck.index] ?? firstFinite(atrs) ?? 0;
    if (height < atr * 1.6) continue;
    const pulledBack = bottom ? last.close < neck.price && last.close > a.price : last.close > neck.price && last.close < a.price;
    if (!pulledBack) continue;
    const towardSecond = bottom
      ? (neck.price - last.close) / Math.max(1e-9, neck.price - a.price)
      : (last.close - neck.price) / Math.max(1e-9, a.price - neck.price);
    if (towardSecond < 0.72) continue;
    if (logGap(last.close, a.price) > Math.log(1.08)) continue;
    const volume = volumeCheck(bars, {
      dryFrom: neck.index,
      dryTo: bars.length - 1,
      baseFrom: a.index,
      baseTo: neck.index,
      breakoutIndex: null,
    });

    const invalidation = a.price;
    const target = bottom ? neck.price + height : neck.price - height;
    const flags = uniqueShapeFlags([
      logHeight > Math.log(1.5) ? "Bounce exceeds 50% height cap" : null,
      logGap(last.close, a.price) > Math.log(1 + Math.max(0.04, vol.alignTol)) ? "Uneven twins (Adam & Eve)" : null,
      staleShapeFlag(interval, bars.length, neck.index),
      ...volumeShapeFlags(volume),
    ]);
    const geometry =
      0.4 * (bandScore(Math.min(logHeight, Math.log(1.5)), Math.log(1.06), Math.log(1.5), Math.log(1.09), Math.log(1.38)) || 0.4) +
      0.35 * clamp01(towardSecond) +
      0.25 * Math.min(1, height / Math.max(atr * 2.4, a.price * 0.08));
    const recency = recencyScore(bars.length, neck.index, lookback);
    const score = composeScore(geometry, volume.score, recency);
    const nextHint = bottom
      ? `The first bottom and center peak are in. Price is pulling back toward a second bottom near $${a.price.toFixed(2)}. Confirmation needs that second low to hold, then a close above the neckline at $${neck.price.toFixed(2)}. The setup fails if price closes below $${invalidation.toFixed(2)}.`
      : `The first top and center dip are in. Price is bouncing toward a second top near $${a.price.toFixed(2)}. Confirmation needs that second high to stall, then a close below the neckline at $${neck.price.toFixed(2)}. The setup fails if price closes above $${invalidation.toFixed(2)}.`;

    found.push(
      finishPattern({
        kind: bottom ? "double-bottom" : "double-top",
        status: "developing",
        score,
        fit: { geometry, volume: volume.score, recency },
        interval,
        pivots: [a, neck],
        contour: uniqueTimes([
          { time: a.time, price: a.price },
          { time: neck.time, price: neck.price },
          { time: last.time, price: last.close },
        ]),
        neckline: {
          start: { time: neck.time, price: neck.price },
          end: { time: last.time, price: neck.price },
          slope: 0,
        },
        breakout: neck.price,
        invalidation,
        target,
        lastClose: last.close,
        volumeNote: volume.note,
        startIndex: a.index,
        endIndex: bars.length - 1,
        completeIndex: bars.length - 1,
        bars,
        nextHint,
        shapeFlags: flags,
      }),
    );
  }
  return found;
}

function findDevelopingCoils(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  atrs: readonly (number | null)[],
  interval: PatternInterval,
): ChartPattern[] {
  const lookback = interval === "1wk" ? 40 : 120;
  const minSpan = interval === "1wk" ? 8 : 24;
  const found: ChartPattern[] = [];
  const last = bars[bars.length - 1]!;
  const windowStart = Math.max(0, bars.length - 1 - lookback);
  const highs = pivots.filter((pivot) => pivot.kind === "high" && pivot.index >= windowStart);
  const lows = pivots.filter((pivot) => pivot.kind === "low" && pivot.index >= windowStart);
  if (highs.length < 3 || lows.length < 3) return [];
  const firstHigh = highs[0]!;
  const lastHigh = highs[highs.length - 1]!;
  const firstLow = lows[0]!;
  const lastLow = lows[lows.length - 1]!;
  const start = Math.min(firstHigh.index, firstLow.index);
  if (bars.length - 1 - start < minSpan) return [];
  const fallingHighs = lastHigh.price < firstHigh.price * 0.995;
  const risingLows = lastLow.price > firstLow.price * 1.005;
  if (!fallingHighs && !risingLows) return [];
  const earlyRange = Math.abs(firstHigh.price - firstLow.price);
  const lateRange = Math.abs(lastHigh.price - lastLow.price);
  if (!(earlyRange > 0) || lateRange / earlyRange > 0.82) return [];
  const atr = atrs[bars.length - 1] ?? firstFinite(atrs) ?? 0;
  if (atr > 0 && lateRange < atr * 0.6) return [];
  const volume = volumeCheck(bars, {
    dryFrom: Math.max(start, bars.length - 16),
    dryTo: bars.length - 1,
    baseFrom: start,
    baseTo: Math.max(start, bars.length - 17),
    breakoutIndex: null,
  });
  let kind: PatternKind = "symmetrical-triangle";
  if (!fallingHighs && risingLows) kind = "ascending-triangle";
  else if (fallingHighs && !risingLows) kind = "descending-triangle";
  const breakout = kind === "descending-triangle" ? lastLow.price : lastHigh.price;
  const invalidation = kind === "descending-triangle" ? lastHigh.price : lastLow.price;
  const height = Math.abs(firstHigh.price - firstLow.price);
  const target = kind === "descending-triangle" ? breakout - height : breakout + height;
  if (kind !== "descending-triangle" && last.close > breakout) return [];
  if (kind === "descending-triangle" && last.close < breakout) return [];
  const geometry = 0.45 * clamp01(1 - lateRange / earlyRange) + 0.3 * (fallingHighs && risingLows ? 1 : 0.82) + 0.25;
  const recency = recencyScore(bars.length, lastHigh.index, lookback);
  const score = composeScore(geometry, volume.score, recency);
  const flags = uniqueShapeFlags([...volumeShapeFlags(volume)]);
  const nextHint =
    kind === "ascending-triangle"
      ? `The coil is tightening into the apex with rising lows under flat resistance. Confirmation is a close above $${breakout.toFixed(2)}. The setup fails on a close below $${invalidation.toFixed(2)}.`
      : kind === "descending-triangle"
        ? `The coil is tightening into the apex with falling highs over flat support. Confirmation is a close below $${breakout.toFixed(2)}. The setup fails on a close above $${invalidation.toFixed(2)}.`
        : `The triangle / VCP coil is contracting into the apex. A close above $${lastHigh.price.toFixed(2)} confirms the upside path; a close below $${lastLow.price.toFixed(2)} confirms the downside path.`;

  found.push(
    finishPattern({
      kind,
      status: "developing",
      score,
      fit: { geometry, volume: volume.score, recency },
      interval,
      pivots: [firstHigh, firstLow, lastHigh, lastLow],
      contour: [
        { time: firstHigh.time, price: firstHigh.price },
        { time: lastHigh.time, price: lastHigh.price },
        { time: lastLow.time, price: lastLow.price },
        { time: firstLow.time, price: firstLow.price },
      ],
      neckline: {
        start: { time: bars[start]!.time, price: breakout },
        end: { time: last.time, price: breakout },
        slope: 0,
      },
      breakout,
      invalidation,
      target,
      lastClose: last.close,
      volumeNote: volume.note,
      startIndex: start,
      endIndex: bars.length - 1,
      completeIndex: bars.length - 1,
      bars,
      direction: kind === "symmetrical-triangle" ? "neutral" : kind === "descending-triangle" ? "bearish" : "bullish",
      drawStyle: "straight",
      boundaries: [
        [
          { time: firstHigh.time, price: firstHigh.price },
          { time: last.time, price: lastHigh.price },
        ],
        [
          { time: firstLow.time, price: firstLow.price },
          { time: last.time, price: lastLow.price },
        ],
      ],
      nextHint,
      shapeFlags: flags,
    }),
  );
  return found;
}

export function finishPattern(input: {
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
  drawStyle?: PatternDrawStyle;
  boundaries?: PatternPoint[][];
  contractionArc?: PatternPoint[];
  nextHint?: string | null;
  cupHandle?: CupHandleMeta;
  shapeFlags?: string[];
}): ChartPattern {
  const start = input.bars[input.startIndex]!;
  const end = input.bars[Math.min(input.endIndex, input.bars.length - 1)]!;
  const targetPct = projectedTargetPct(input.breakout, input.target);
  const score = round4(clamp01(input.score));
  const direction: PatternDirection =
    input.direction ?? (isBearishPattern(input.kind) ? "bearish" : isBidirectionalPattern(input.kind) && input.status !== "triggered" ? "neutral" : "bullish");
  const bullish = direction !== "bearish";
  const triggerIndex = firstCloseBeyondNeckline(
    input.bars,
    input.completeIndex,
    input.neckline,
    input.breakout,
    bullish ? "above" : "below",
  );
  const invalidIndex =
    direction === "neutral"
      ? null
      : firstCloseBeyondInvalidation(input.bars, input.completeIndex, input.invalidation, bullish);
  const targetIndex =
    direction === "neutral" ? null : firstCloseReachedTarget(input.bars, input.completeIndex, input.kind, input.target, input.breakout);
  const barsSinceTrigger = triggerIndex == null ? null : input.bars.length - 1 - triggerIndex;
  const invalidatedAfter = invalidIndex != null;
  const targetReached = targetIndex != null;
  const freshSignal =
    !invalidatedAfter &&
    !targetReached &&
    input.status === "triggered" &&
    barsSinceTrigger != null &&
    barsSinceTrigger < patternFreshWindow(input.interval);
  return {
    id: `${input.kind}:${input.startIndex}:${input.pivots[input.pivots.length - 1]!.index}`,
    kind: input.kind,
    status: input.status,
    score,
    fit: {
      geometry: round4(clamp01(input.fit.geometry)),
      volume: round4(clamp01(input.fit.volume)),
      recency: round4(clamp01(input.fit.recency)),
    },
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
    targetReached,
    targetReachedTime: targetIndex == null ? null : input.bars[targetIndex]!.time,
    invalidatedAfter,
    invalidatedTime: invalidIndex == null ? null : input.bars[invalidIndex]!.time,
    freshSignal,
    barsSinceTrigger,
    volumeNote: input.volumeNote,
    startIndex: input.startIndex,
    endIndex: input.endIndex,
    startTime: start.time,
    endTime: end.time,
    direction,
    drawStyle: input.drawStyle ?? (isStraightEdgedPattern(input.kind) ? "straight" : "smooth"),
    boundaries: input.boundaries?.map((line) => line.map((point) => ({ ...point }))),
    contractionArc: input.contractionArc?.map((point) => ({ ...point })),
    stage: input.status,
    nextHint: input.nextHint ?? null,
    cupHandle: input.cupHandle
      ? {
          leftRim: { ...input.cupHandle.leftRim },
          cupLow: { ...input.cupHandle.cupLow },
          rightRim: { ...input.cupHandle.rightRim },
          handleLow: { ...input.cupHandle.handleLow },
          handleRecovery: input.cupHandle.handleRecovery ? { ...input.cupHandle.handleRecovery } : undefined,
          baseDuration: { ...input.cupHandle.baseDuration },
          notes: [...input.cupHandle.notes],
        }
      : undefined,
    shapeFlags: uniqueShapeFlags(input.shapeFlags ?? []),
  };
}

function patternKeepRank(pattern: ChartPattern): number {
  if (pattern.freshSignal) return 4;
  if (patternIsHistorical(pattern)) return 1;
  if (pattern.status === "triggered") return 3;
  if (pattern.status === "forming") return 2;
  return 1.5;
}

function pickNonOverlapping(patterns: readonly ChartPattern[], max: number): ChartPattern[] {
  const kept: ChartPattern[] = [];
  for (const pattern of patterns) {
    const hit = kept.findIndex((other) => overlaps(pattern, other));
    if (hit >= 0) {
      const other = kept[hit]!;
      const boxBeatsDouble =
        pattern.kind === "flat-base" &&
        (other.kind === "double-top" || other.kind === "double-bottom") &&
        !(other.freshSignal && !pattern.freshSignal);
      if (boxBeatsDouble) kept[hit] = pattern;
      if (pattern.kind === "cup-handle" && other.kind === "cup-handle" && cupBeatsCup(pattern, other)) {
        kept[hit] = pattern;
      } else if (pattern.kind === "cup-handle" && other.kind !== "cup-handle" && pattern.score >= patternMinScore()) {
        kept[hit] = pattern;
      }
      continue;
    }
    kept.push(pattern);
    if (kept.length >= max) break;
  }
  return kept;
}

/** Keep the highest-ranked detection per kind/span; preserve cross-kind overlaps. */
export function pickDistinctPatternCandidates(patterns: readonly ChartPattern[], max: number): ChartPattern[] {
  const kept: ChartPattern[] = [];
  for (const pattern of patterns) {
    if (kept.some((other) => other.kind === pattern.kind && overlaps(pattern, other))) continue;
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

export function composeScore(geometry: number, volume: number, recency: number): number {
  return clamp01(
    PATTERN_FIT_GEOMETRY_WEIGHT * clamp01(geometry) +
      PATTERN_FIT_VOLUME_WEIGHT * clamp01(volume) +
      PATTERN_FIT_RECENCY_WEIGHT * clamp01(recency),
  );
}

export function patternFitScore(score: number): string {
  if (!Number.isFinite(score)) return "—";
  return `${Math.round(score * 100)}/100`;
}

export function volumeCheck(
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

export function safeLog(price: number): number {
  return Math.log(Math.max(price, 1e-9));
}

export function logGap(a: number, b: number): number {
  return Math.abs(safeLog(a) - safeLog(b));
}

function laterComparableLeftRim(
  bars: readonly ChartCandle[],
  left: number,
  cup: number,
  rightPrice: number,
): boolean {
  const currentGap = Math.abs(bars[left]!.high - rightPrice);
  for (let i = left + 2; i <= cup; i++) {
    const high = bars[i]!.high;
    if (high < rightPrice * 0.94) continue;
    const laterPeak = high >= (bars[i - 1]?.high ?? 0) && high >= (bars[i + 1]?.high ?? 0);
    if (!laterPeak) continue;
    if (Math.abs(high - rightPrice) + 1e-9 < currentGap * 0.85) return true;
  }
  return false;
}

function leftRimIsCupPeak(bars: readonly ChartCandle[], left: number, cup: number): boolean {
  const peak = bars[left]!.high;
  for (let i = left + 1; i <= cup; i++) {
    if (bars[i]!.high > peak * 1.001) return false;
  }
  return true;
}

function cupLateDropIsV(
  bars: readonly ChartCandle[],
  trough: number,
  rim: number,
  cupLow: number,
  interval: PatternInterval,
): boolean {
  const look = interval === "1wk" ? 3 : 8;
  const before = bars[Math.max(0, trough - look)];
  if (!before) return false;
  const mid = cupLow + 0.5 * (rim - cupLow);
  if (before.low > mid) return true;
  const twoBack = bars[Math.max(0, trough - (interval === "1wk" ? 2 : 6))];
  const depth = Math.max(1e-9, rim - cupLow);
  return Boolean(twoBack && (twoBack.low - cupLow) / depth > 0.35);
}

function cupDescentIsCliff(
  bars: readonly ChartCandle[],
  left: number,
  trough: number,
  rim: number,
  cupLow: number,
): boolean {
  const leftSpan = trough - left;
  if (leftSpan < 4) return true;
  const mid = cupLow + 0.5 * (rim - cupLow);
  let firstMid = -1;
  for (let i = left; i <= trough; i++) {
    if (bars[i]!.low <= mid) {
      firstMid = i;
      break;
    }
  }
  if (firstMid < 0) return true;
  return (firstMid - left) / leftSpan > 0.82;
}

function cupBeatsCup(challenger: ChartPattern, incumbent: ChartPattern): boolean {
  const challengerRim = challenger.pivots[0]?.price ?? 0;
  const incumbentRim = incumbent.pivots[0]?.price ?? 0;
  if (challengerRim > incumbentRim * 1.01) return true;
  if (incumbentRim > challengerRim * 1.01) return false;
  const challengerSpan = challenger.endIndex - challenger.startIndex;
  const incumbentSpan = incumbent.endIndex - incumbent.startIndex;
  if (challenger.status !== "developing" && incumbent.status === "developing") return true;
  return challengerSpan > incumbentSpan + 2;
}

function cupHighCandidates(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  radius: number,
): PatternPivot[] {
  const byIndex = new Map<number, PatternPivot>();
  for (const pivot of pivots) {
    if (pivot.kind === "high") byIndex.set(pivot.index, pivot);
  }
  const span = Math.max(1, radius);
  for (let i = span; i < bars.length - 1; i++) {
    const high = bars[i]!.high;
    let local = true;
    for (let j = Math.max(0, i - span); j <= Math.min(bars.length - 1, i + span); j++) {
      if (j !== i && bars[j]!.high > high) {
        local = false;
        break;
      }
    }
    if (local && !byIndex.has(i)) byIndex.set(i, pivotAt(bars, i, high, "high"));
  }
  return [...byIndex.values()].sort((a, b) => a.index - b.index);
}

function lowestLowPivot(bars: readonly ChartCandle[], from: number, to: number): PatternPivot | null {
  if (to <= from) return null;
  let best = from + 1;
  for (let i = from + 1; i <= to; i++) {
    if (bars[i]!.low < bars[best]!.low) best = i;
  }
  if (best <= from) return null;
  return pivotAt(bars, best, bars[best]!.low, "low");
}

function priorUptrendSoftOk(bars: readonly ChartCandle[], leftIndex: number, leftPrice: number, atrPct: number): boolean {
  if (!(leftPrice > 0) || leftIndex < 1) return false;
  const lookback = Math.min(leftIndex, 80);
  const start = leftIndex - lookback;
  let minPx = bars[start]!.low;
  for (let i = start; i <= leftIndex; i++) minPx = Math.min(minPx, bars[i]!.low);
  if (!(minPx > 0)) return false;
  const advance = (leftPrice - minPx) / minPx;
  return advance >= 0.08 || advance >= 1.6 * Math.max(0, atrPct);
}

function handleHasRecovered(
  bars: readonly ChartCandle[],
  handleIndex: number,
  rightPrice: number,
  handleLow: number,
  handleDepth: number,
): boolean {
  if (handleIndex >= bars.length - 1) return handleDepth < 0.08;
  const last = bars[bars.length - 1]!;
  const span = Math.max(1e-9, rightPrice - handleLow);
  if (last.close >= handleLow + 0.28 * span) return true;
  if (last.close >= rightPrice * 0.94) return true;
  return false;
}

function handleRecoveryPoint(bars: readonly ChartCandle[], handleIndex: number, rim: number): PatternPivot {
  let best = handleIndex;
  for (let i = handleIndex; i < bars.length; i++) {
    if (bars[i]!.close >= bars[best]!.close) best = i;
  }
  const price = Math.min(rim, Math.max(bars[best]!.close, bars[handleIndex]!.close));
  return pivotAt(bars, best, price, "high");
}

function cupRoundnessScore(
  bars: readonly ChartCandle[],
  left: number,
  trough: number,
  right: number,
  rim: number,
  cupLow: number,
): number {
  if (!cupIsRounded(bars, left, trough, right, rim, cupLow)) return 0;
  const span = Math.max(1, right - left);
  const troughPos = (trough - left) / span;
  const symmetry = 1 - Math.abs(troughPos - 0.5) / 0.3;
  let near = 0;
  const band = cupLow + (rim - cupLow) * 0.18;
  for (let i = Math.max(left, trough - 4); i <= Math.min(right, trough + 4); i++) {
    if (bars[i]!.low <= band) near += 1;
  }
  return clamp01(0.55 * clamp01(symmetry) + 0.45 * Math.min(1, near / 5));
}

function cupDepthScore(depthPct: number): number {
  if (depthPct < CUP_STRUCTURAL_MIN_DEPTH || depthPct > CUP_STRUCTURAL_MAX_DEPTH) return 0;
  if (depthPct >= 0.12 && depthPct <= 0.35) return 1;
  if (depthPct < 0.12) return clamp01((depthPct - CUP_STRUCTURAL_MIN_DEPTH) / 0.04);
  if (depthPct <= 0.6) return clamp01(1 - (depthPct - 0.35) / 0.45);
  return clamp01(0.42 - (depthPct - 0.6) / 0.3);
}

function rimComparabilityScore(rimGap: number): number {
  if (rimGap >= 0.12) return 0;
  if (rimGap <= 0.03) return 1;
  return clamp01(1 - (rimGap - 0.03) / 0.09);
}

function cupHandleSoftScore(handleDepth: number, k: number, atrPct: number): number {
  const textbookHi = k >= 1.8 ? 0.18 : 0.12;
  const stretchedHi = k >= 1.8 ? 0.35 : 0.22;
  const hard = k >= 1.8 ? CUP_STRUCTURAL_MAX_HANDLE_HIGH_BETA : CUP_STRUCTURAL_MAX_HANDLE_QUIET;
  if (handleDepth < 0.025 || handleDepth > hard) return 0;
  if (handleDepth >= 0.05 && handleDepth <= textbookHi) return 1;
  if (handleDepth < 0.05) return clamp01((handleDepth - 0.025) / 0.025);
  if (handleDepth <= stretchedHi) return clamp01(1 - (handleDepth - textbookHi) / Math.max(1e-9, stretchedHi - textbookHi) * 0.35);
  void atrPct;
  return clamp01(0.55 - (handleDepth - stretchedHi) / Math.max(1e-9, hard - stretchedHi) * 0.35);
}

function handleLogPosScore(logPos: number): number {
  if (logPos >= 0.5) return 1;
  if (logPos >= 0.4) return 0.72;
  if (logPos >= 0.34) return 0.48;
  return 0;
}

function cupDurationScore(cupBars: number, interval: PatternInterval): number {
  if (interval === "1wk") {
    if (cupBars >= 7 && cupBars <= 65) return 1;
    if (cupBars <= CUP_MAX_WEEKLY_BARS) return clamp01(1 - (cupBars - 65) / 50);
    return 0.2;
  }
  if (cupBars >= 35 && cupBars <= 220) return 1;
  if (cupBars <= CUP_MAX_DAILY_BARS) return 0.7;
  return 0.2;
}

function cupVolumeScore(
  bars: readonly ChartCandle[],
  interval: PatternInterval,
  window: {
    dryFrom: number;
    dryTo: number;
    baseFrom: number;
    baseTo: number;
    breakoutIndex: number | null;
  },
): { score: number; confirmed: boolean; note: string | null } {
  const checked = volumeCheck(bars, window);
  if (checked.confirmed) return checked;
  // Weekly bases can stay visible without a perfect dry-up; daily noise still needs volume.
  if (interval === "1wk") return { score: 0.62, confirmed: false, note: checked.note ?? "Volume unconfirmed" };
  const base = avgVolume(bars, window.baseFrom, window.baseTo);
  const dry = avgVolume(bars, window.dryFrom, window.dryTo);
  if (!(base > 0 && dry > 0 && dry <= base * 0.82)) {
    return { score: 0.28, confirmed: false, note: "Volume unconfirmed" };
  }
  return checked;
}

function formatCupDate(time: ChartTime): string {
  const iso = typeof time === "number" ? new Date((time < 1e12 ? time * 1000 : time)).toISOString().slice(0, 10) : String(time).slice(0, 10);
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${d}, ${y}`;
}

function monthsBetweenTimes(start: ChartTime, end: ChartTime): number {
  const a = Date.parse(`${String(start).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(end).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 1;
  return Math.max(1, Math.round((b - a) / (30.4375 * 24 * 60 * 60 * 1000)));
}

function cupHandleNotes(input: {
  depthPct: number;
  handleDepth: number;
  cupBars: number;
  interval: PatternInterval;
  closeLogPos: number;
  volumeNote: string | null;
  kHint?: number;
}): string[] {
  const notes: string[] = [];
  if (input.depthPct >= 0.12 && input.depthPct <= 0.35) {
    notes.push(`Cup depth ${(input.depthPct * 100).toFixed(1)}% is textbook (about 12–35%).`);
  } else if (input.depthPct > 0.35) {
    notes.push(`Cup depth ${(input.depthPct * 100).toFixed(1)}% is stretched versus a textbook 12–35% base.`);
  } else {
    notes.push(`Cup depth ${(input.depthPct * 100).toFixed(1)}% is shallower than a textbook 12% cup.`);
  }
  if (input.handleDepth >= 0.05 && input.handleDepth <= 0.15) {
    notes.push(`Handle shakeout ${(input.handleDepth * 100).toFixed(1)}% is textbook.`);
  } else if (input.handleDepth > 0.15) {
    notes.push(`Handle shakeout ${(input.handleDepth * 100).toFixed(1)}% is stretched; high-beta bases can pull back this far and still recover.`);
  } else {
    notes.push(`Handle shakeout ${(input.handleDepth * 100).toFixed(1)}% is shallow.`);
  }
  if (input.closeLogPos >= 0.5) notes.push("The handle held the upper half of the cup on a log scale.");
  else notes.push("The handle dipped into the lower half of the cup on a log scale — stretched versus O'Neil's upper-half rule.");
  if (input.interval === "1wk") {
    if (input.cupBars <= 65) notes.push(`Weekly cup length is ${input.cupBars} bars, inside a textbook 7–65 week window.`);
    else notes.push(`Weekly cup length is ${input.cupBars} bars (~${Math.round(input.cupBars / 4.345)} months), a longer Bulkowski-style base.`);
  }
  if (input.volumeNote === "Volume dry-up" || input.volumeNote === "Dry-up then breakout volume") {
    notes.push("Volume contracted in the handle, which is the textbook pause.");
  } else if (input.volumeNote === "Breakout volume expansion") {
    notes.push("Breakout volume expanded, though the handle itself did not fully dry up.");
  } else {
    notes.push("Handle volume did not fully dry up — stretched versus a quiet textbook pause.");
  }
  return notes;
}

function buildCupHandleMeta(input: {
  bars: readonly ChartCandle[];
  left: PatternPivot;
  cup: PatternPivot;
  right: PatternPivot;
  handleLow: PatternPivot;
  recovery: PatternPivot;
  depthPct: number;
  handleDepth: number;
  cupBars: number;
  interval: PatternInterval;
  volumeNote: string | null;
  closeLogPos: number;
}): CupHandleMeta {
  const start = input.left.time;
  const end = input.bars[input.bars.length - 1]!.time;
  const months = monthsBetweenTimes(start, end);
  return {
    leftRim: { time: input.left.time, price: round4(input.left.price) },
    cupLow: { time: input.cup.time, price: round4(input.cup.price), depthPct: round4(input.depthPct) },
    rightRim: { time: input.right.time, price: round4(input.right.price) },
    handleLow: { time: input.handleLow.time, price: round4(input.handleLow.price), pullbackPct: round4(input.handleDepth) },
    handleRecovery: { time: input.recovery.time, price: round4(input.recovery.price) },
    baseDuration: {
      months,
      start,
      end,
      label: `Base forming: ~${months} months · ${formatCupDate(start)} – ${formatCupDate(end)}`,
    },
    notes: cupHandleNotes(input),
  };
}

function weekEndIso(monday: string): string {
  const [y, m, d] = monday.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + 6));
  return dt.toISOString().slice(0, 10);
}

function dailyExtremeInWeek(
  daily: readonly ChartCandle[],
  weekStart: string,
  side: "high" | "low",
): { time: ChartTime; price: number } | null {
  const weekEnd = weekEndIso(weekStart);
  let best: ChartCandle | null = null;
  for (const bar of daily) {
    const day = String(bar.time).slice(0, 10);
    if (day < weekStart || day > weekEnd) continue;
    if (!best) {
      best = bar;
      continue;
    }
    if (side === "high" ? bar.high > best.high : bar.low < best.low) best = bar;
  }
  if (!best) return null;
  return { time: best.time, price: side === "high" ? best.high : best.low };
}

function stampCupHandleDailyDates(
  pattern: ChartPattern,
  interval: PatternInterval,
  daily?: readonly ChartCandle[],
): ChartPattern {
  if (interval !== "1wk" || !pattern.cupHandle || !daily?.length) return pattern;
  const meta = pattern.cupHandle;
  const leftWeek = String(meta.leftRim.time).slice(0, 10);
  const cupWeek = String(meta.cupLow.time).slice(0, 10);
  const rightWeek = String(meta.rightRim.time).slice(0, 10);
  const handleWeek = String(meta.handleLow.time).slice(0, 10);
  const left = dailyExtremeInWeek(daily, leftWeek, "high");
  const cup = dailyExtremeInWeek(daily, cupWeek, "low");
  const right = dailyExtremeInWeek(daily, rightWeek, "high");
  const handle = dailyExtremeInWeek(daily, handleWeek, "low");
  const next: CupHandleMeta = {
    ...meta,
    leftRim: left ? { time: left.time, price: round4(left.price) } : meta.leftRim,
    cupLow: cup ? { ...meta.cupLow, time: cup.time, price: round4(cup.price) } : meta.cupLow,
    rightRim: right ? { time: right.time, price: round4(right.price) } : meta.rightRim,
    handleLow: handle ? { ...meta.handleLow, time: handle.time, price: round4(handle.price) } : meta.handleLow,
  };
  const months = monthsBetweenTimes(next.leftRim.time, meta.baseDuration.end);
  next.baseDuration = {
    ...meta.baseDuration,
    months,
    start: next.leftRim.time,
    label: `Base forming: ~${months} months · ${formatCupDate(next.leftRim.time)} – ${formatCupDate(meta.baseDuration.end)}`,
  };
  // Keep weekly pivot/contour times on the Monday bar so the chart projector can still place them.
  return { ...pattern, cupHandle: next };
}

function parseCupHandleMeta(raw: unknown): CupHandleMeta | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const row = raw as Record<string, unknown>;
  const point = (value: unknown): CupHandleAnchor | null => {
    if (!value || typeof value !== "object") return null;
    const item = value as Record<string, unknown>;
    const price = Number(item.price);
    if (!Number.isFinite(price) || item.time == null) return null;
    return { time: item.time as ChartTime, price };
  };
  const leftRim = point(row.leftRim);
  const cupLow = point(row.cupLow);
  const rightRim = point(row.rightRim);
  const handleLow = point(row.handleLow);
  if (!leftRim || !cupLow || !rightRim || !handleLow) return undefined;
  const cupRow = row.cupLow as Record<string, unknown>;
  const handleRow = row.handleLow as Record<string, unknown>;
  const duration = row.baseDuration && typeof row.baseDuration === "object" ? (row.baseDuration as Record<string, unknown>) : null;
  if (!duration || duration.start == null || duration.end == null) return undefined;
  const months = Number(duration.months);
  return {
    leftRim,
    cupLow: { ...cupLow, depthPct: Number(cupRow.depthPct) || 0 },
    rightRim,
    handleLow: { ...handleLow, pullbackPct: Number(handleRow.pullbackPct) || 0 },
    handleRecovery: point(row.handleRecovery) ?? undefined,
    baseDuration: {
      months: Number.isFinite(months) ? months : 1,
      start: duration.start as ChartTime,
      end: duration.end as ChartTime,
      label: typeof duration.label === "string" ? duration.label : "",
    },
    notes: Array.isArray(row.notes) ? row.notes.filter((note): note is string => typeof note === "string") : [],
  };
}

function cupIsRounded(
  bars: readonly ChartCandle[],
  left: number,
  trough: number,
  right: number,
  rim: number,
  cupLow: number,
): boolean {
  if (!(rim > 0) || !(cupLow > 0) || cupLow >= rim) return false;
  const logRim = safeLog(rim);
  const logCup = safeLog(cupLow);
  const logDepth = logRim - logCup;
  if (!(logDepth > 0)) return false;
  const span = right - left;
  if (span < 6) return false;
  const leftSpan = trough - left;
  const rightSpan = right - trough;
  const minSide = span >= 40 ? 8 : Math.max(3, Math.round(span * 0.22));
  if (leftSpan < minSide) return false;
  if (rightSpan < minSide) return false;

  const leftDrop = bars[Math.min(trough, left + Math.max(2, Math.round(leftSpan * 0.35)))]!;
  const rightRise = bars[Math.max(trough, right - Math.max(2, Math.round(rightSpan * 0.35)))]!;
  if (safeLog(leftDrop.low) > logRim - logDepth * 0.18) return false;
  if (safeLog(rightRise.low) > logRim - logDepth * 0.18) return false;

  let belowMid = 0;
  let inBowl = 0;
  const mid = logRim - logDepth * 0.45;
  const bowl = logRim - logDepth * 0.4;
  for (let i = left; i <= right; i++) {
    const logLow = safeLog(bars[i]!.low);
    if (logLow <= mid) belowMid += 1;
    if (logLow <= bowl) inBowl += 1;
  }
  if (belowMid < Math.max(5, Math.round(span * 0.24))) return false;
  if (inBowl < Math.max(5, Math.round(span * 0.28))) return false;

  const near = logCup + logDepth * 0.18;
  let nearTrough = 0;
  for (let i = Math.max(left, trough - 3); i <= Math.min(right, trough + 3); i++) {
    if (safeLog(bars[i]!.low) <= near) nearTrough += 1;
  }
  if (nearTrough < 2) return false;

  const prev = bars[trough - 1];
  const next = bars[trough + 1];
  if (prev && next && safeLog(prev.low) > logCup + logDepth * 0.35 && safeLog(next.low) > logCup + logDepth * 0.35) {
    return false;
  }
  return true;
}

function cosineEase(t: number): number {
  return (1 - Math.cos(Math.max(0, Math.min(1, t)) * Math.PI)) / 2;
}

export function sampleLogArc(
  bars: readonly ChartCandle[],
  fromIndex: number,
  fromPrice: number,
  toIndex: number,
  toPrice: number,
  steps: number,
): PatternPoint[] {
  const points: PatternPoint[] = [];
  const span = Math.max(1, toIndex - fromIndex);
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const index = Math.round(fromIndex + t * span);
    const bar = bars[Math.max(0, Math.min(bars.length - 1, index))]!;
    const logPrice = safeLog(fromPrice) + (safeLog(toPrice) - safeLog(fromPrice)) * cosineEase(t);
    points.push({
      time: bar.time,
      price: Math.exp(logPrice),
    });
  }
  return points;
}

function sampleCupArc(
  bars: readonly ChartCandle[],
  from: PatternPivot,
  to: PatternPivot,
  steps: number,
): PatternPoint[] {
  return sampleLogArc(bars, from.index, from.price, to.index, to.price, steps);
}

function shoulderContour(_bars: readonly ChartCandle[], pivots: readonly PatternPivot[]): PatternPoint[] {
  return uniqueTimes(pivots.map((pivot) => ({ time: pivot.time, price: pivot.price })));
}

function cupContour(
  bars: readonly ChartCandle[],
  left: PatternPivot,
  cup: PatternPivot,
  right: PatternPivot,
  handle: PatternPivot,
  recovery?: PatternPivot | null,
): PatternPoint[] {
  const leftSteps = Math.max(6, Math.round((cup.index - left.index) / 3));
  const rightSteps = Math.max(6, Math.round((right.index - cup.index) / 3));
  const handleSteps = Math.max(4, Math.round((handle.index - right.index) / 3));
  const points = [
    ...sampleCupArc(bars, left, cup, leftSteps),
    ...sampleCupArc(bars, cup, right, rightSteps),
    ...sampleLogArc(bars, right.index, right.price, handle.index, handle.price, handleSteps),
  ];
  if (recovery && recovery.index > handle.index) {
    const recoverSteps = Math.max(4, Math.round((recovery.index - handle.index) / 3));
    points.push(...sampleLogArc(bars, handle.index, handle.price, recovery.index, recovery.price, recoverSteps));
  }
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

function lowestCloseBetween(bars: readonly ChartCandle[], from: number, to: number): PatternPivot | null {
  if (to <= from) return null;
  let best = from + 1;
  for (let i = from + 1; i <= to; i++) {
    if (bars[i]!.close < bars[best]!.close) best = i;
  }
  if (best <= from) return null;
  return pivotAt(bars, best, bars[best]!.close, "low");
}

function deepestCloseAfter(bars: readonly ChartCandle[], from: number, to: number): PatternPivot | null {
  return lowestCloseBetween(bars, from, to);
}

export function firstCloseBeyond(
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

function necklinePriceAt(neckline: PatternNeckline, bars: readonly ChartCandle[], index: number, fallback: number): number {
  const endIndex = bars.length - 1;
  if (!Number.isFinite(neckline.slope) || neckline.slope === 0) return fallback;
  return neckline.end.price - neckline.slope * (endIndex - index);
}

function firstCloseBeyondNeckline(
  bars: readonly ChartCandle[],
  from: number,
  neckline: PatternNeckline,
  fallback: number,
  side: "above" | "below",
): number | null {
  for (let i = Math.max(0, from); i < bars.length; i++) {
    const level = necklinePriceAt(neckline, bars, i, fallback);
    if (side === "above" && bars[i]!.close > level) return i;
    if (side === "below" && bars[i]!.close < level) return i;
  }
  return null;
}

function firstCloseBeyondInvalidation(
  bars: readonly ChartCandle[],
  fromIndex: number,
  invalidation: number,
  bullish: boolean,
): number | null {
  for (let i = Math.max(0, fromIndex); i < bars.length; i++) {
    const close = bars[i]!.close;
    if (bullish ? close < invalidation : close > invalidation) return i;
  }
  return null;
}

function firstCloseReachedTarget(
  bars: readonly ChartCandle[],
  fromIndex: number,
  kind: PatternKind,
  target: number,
  breakout?: number,
): number | null {
  for (let i = Math.max(0, fromIndex); i < bars.length; i++) {
    if (hasReachedTarget(kind, bars[i]!.close, target, breakout)) return i;
  }
  return null;
}

const DOUBLE_LEAD_MAX = 25;

function capNearNeckline(price: number, neckline: number, bottom: boolean): number {
  return bottom ? Math.min(price, neckline) : Math.max(price, neckline);
}

function doubleLeadIndex(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  first: PatternPivot,
  bottom: boolean,
): number {
  const prior = [...pivots].reverse().find((pivot) => pivot.index < first.index && pivot.kind === (bottom ? "high" : "low"));
  if (prior && first.index - prior.index <= DOUBLE_LEAD_MAX + 8) return prior.index;
  const from = Math.max(0, first.index - DOUBLE_LEAD_MAX);
  if (from >= first.index) return first.index;
  let best = from;
  for (let i = from; i < first.index; i++) {
    if (bottom ? bars[i]!.high >= bars[best]!.high : bars[i]!.low <= bars[best]!.low) best = i;
  }
  return best;
}

function doubleContour(
  bars: readonly ChartCandle[],
  pivots: readonly PatternPivot[],
  first: PatternPivot,
  neck: PatternPivot,
  second: PatternPivot,
  bottom: boolean,
  status: PatternStatus,
  neckline: number,
): PatternPoint[] {
  const leadIndex = doubleLeadIndex(bars, pivots, first, bottom);
  const leadBar = bars[leadIndex]!;
  const leadPrice = capNearNeckline(bottom ? leadBar.high : leadBar.low, neckline, bottom);
  const followIndex =
    status === "triggered"
      ? (firstCloseBeyond(bars, second.index, neckline, bottom ? "above" : "below") ?? bars.length - 1)
      : bars.length - 1;
  const followBar = bars[followIndex]!;
  return uniqueTimes([
    { time: bars[leadIndex]!.time, price: leadPrice },
    { time: first.time, price: first.price },
    { time: neck.time, price: neck.price },
    { time: second.time, price: second.price },
    { time: followBar.time, price: followBar.close },
  ]);
}

export function recencyScore(length: number, endIndex: number, lookback: number): number {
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

function cupHandleScore(handleDepth: number, atr14Pct: number): number {
  const maxHandle = Math.min(CUP_MAX_HANDLE, Math.max(0.15, 3 * Math.max(0, atr14Pct)));
  // Quiet names keep textbook credit through a 12% handle; high-ATR names use 1.5× ATR.
  const tight = Math.max(1.5 * Math.max(0, atr14Pct), Math.min(0.12, maxHandle));
  const loose = Math.max(tight + 1e-9, maxHandle);
  if (handleDepth > CUP_MAX_HANDLE) return 0;
  if (handleDepth <= tight) return 1;
  if (handleDepth >= loose) return 0;
  return 1 - (handleDepth - tight) / (loose - tight);
}

function priorUptrendOk(bars: readonly ChartCandle[], leftIndex: number, leftPrice: number, atrPct: number): boolean {
  if (!(leftPrice > 0) || leftIndex < 1) return false;
  const lookback = Math.min(leftIndex, 80);
  const start = leftIndex - lookback;
  let minPx = bars[start]!.low;
  for (let i = start; i <= leftIndex; i++) minPx = Math.min(minPx, bars[i]!.low);
  if (!(minPx > 0)) return false;
  const advance = (leftPrice - minPx) / minPx;
  return advance >= CUP_PRIOR_UPTREND || advance >= 2.5 * Math.max(0, atrPct);
}

function lowestLowBetween(bars: readonly ChartCandle[], from: number, to: number): number | null {
  if (to <= from) return null;
  let best = bars[from + 1]?.low;
  if (best == null || !Number.isFinite(best)) return null;
  for (let i = from + 1; i <= to; i++) {
    const low = bars[i]!.low;
    if (low < best) best = low;
  }
  return best;
}

function handleVolumeContracting(bars: readonly ChartCandle[], from: number, to: number): boolean {
  if (to - from < 2) return false;
  const mid = Math.round((from + to) / 2);
  const early = avgVolume(bars, from, mid);
  const late = avgVolume(bars, mid, to);
  return early > 0 && late > 0 && late <= early * 0.92;
}

function deepHandleRecovered(
  bars: readonly ChartCandle[],
  rightIndex: number,
  handleEnd: number,
  rightPrice: number,
  handleLow: number,
  handleDepth: number,
): boolean {
  if (!(handleDepth > CUP_DEEP_HANDLE)) return true;
  const last = bars[bars.length - 1]!;
  const upperHalf = handleLow + 0.5 * (rightPrice - handleLow);
  if (last.close >= upperHalf) return true;
  return handleVolumeContracting(bars, rightIndex, handleEnd);
}

export function bandScore(value: number, min: number, max: number, idealLo: number, idealHi: number): number {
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

export function avgVolume(bars: readonly ChartCandle[], from: number, to: number): number {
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

export function pivotAt(bars: readonly ChartCandle[], index: number, price: number, kind: PatternPivotKind): PatternPivot {
  return { index, time: bars[index]!.time, price, kind };
}

export function firstFinite(values: readonly (number | null)[]): number | null {
  for (const value of values) {
    if (value != null && Number.isFinite(value)) return value;
  }
  return null;
}

export function uniqueTimes(points: PatternPoint[]): PatternPoint[] {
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

function parseFit(raw: unknown): PatternFitParts | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const row = raw as Record<string, unknown>;
  const geometry = Number(row.geometry);
  const volume = Number(row.volume);
  const recency = Number(row.recency);
  if (![geometry, volume, recency].every((value) => Number.isFinite(value))) return undefined;
  return {
    geometry: clamp01(geometry),
    volume: clamp01(volume),
    recency: clamp01(recency),
  };
}

function parsePoints(raw: unknown): PatternPoint[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PatternPoint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return undefined;
    const row = item as Record<string, unknown>;
    const price = Number(row.price);
    if (!Number.isFinite(price)) return undefined;
    out.push({ time: row.time as ChartTime, price });
  }
  return out;
}

function parseBoundaries(raw: unknown): PatternPoint[][] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PatternPoint[][] = [];
  for (const line of raw) {
    const points = parsePoints(line);
    if (!points) return undefined;
    out.push(points);
  }
  return out;
}

function parseOnePattern(raw: unknown): ChartPattern | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const kind = row.kind;
  if (!isPatternKind(kind)) {
    return null;
  }
  const score = typeof row.score === "number" ? row.score : Number(row.score);
  if (!Number.isFinite(score)) return null;
  if (kind === "cup-handle" && score < patternMinScore()) return null;
  const interval = row.interval === "1wk" ? "1wk" : row.interval === "1d" ? "1d" : null;
  if (!interval) return null;
  const status =
    row.status === "triggered" ? "triggered" : row.status === "forming" ? "forming" : row.status === "developing" ? "developing" : null;
  if (!status) return null;
  if (!Array.isArray(row.pivots) || !Array.isArray(row.contour) || !row.neckline || typeof row.neckline !== "object") return null;
  return {
    id: typeof row.id === "string" ? row.id : `${kind}:${score}`,
    kind,
    status,
    score,
    fit: parseFit(row.fit),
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
    targetReachedTime: (row.targetReachedTime as ChartTime | null) ?? null,
    invalidatedAfter: row.invalidatedAfter === true,
    invalidatedTime: (row.invalidatedTime as ChartTime | null) ?? null,
    freshSignal: row.freshSignal === true,
    barsSinceTrigger: typeof row.barsSinceTrigger === "number" && Number.isFinite(row.barsSinceTrigger) ? row.barsSinceTrigger : null,
    volumeNote: typeof row.volumeNote === "string" ? row.volumeNote : null,
    startIndex: Number(row.startIndex),
    endIndex: Number(row.endIndex),
    startTime: row.startTime as ChartTime,
    endTime: row.endTime as ChartTime,
    direction:
      row.direction === "bullish" || row.direction === "bearish" || row.direction === "neutral" ? row.direction : undefined,
    drawStyle: isStraightEdgedPattern(kind) ? "straight" : "smooth",
    boundaries: parseBoundaries(row.boundaries),
    contractionArc: parsePoints(row.contractionArc),
    stage: status,
    nextHint: typeof row.nextHint === "string" ? row.nextHint : null,
    volatilityScale: typeof row.volatilityScale === "number" && Number.isFinite(row.volatilityScale) ? row.volatilityScale : undefined,
    atrPct: typeof row.atrPct === "number" && Number.isFinite(row.atrPct) ? row.atrPct : undefined,
    cupHandle: parseCupHandleMeta(row.cupHandle),
    shapeFlags: Array.isArray(row.shapeFlags)
      ? uniqueShapeFlags(row.shapeFlags.filter((item): item is string => typeof item === "string"))
      : [],
  };
}

export function patternV2Engine(): PatternV2Engine {
  return {
    finishPattern,
    volumeCheck,
    composeScore,
    recencyScore,
    firstCloseBeyond,
    sampleLogArc,
    uniqueTimes,
    pivotAt,
    avgVolume,
    bandScore,
    firstFinite,
    patternMinScore,
  };
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
