import { bbeRibbon, type BbeRibbonPoint } from "@/lib/charts/homily/bbe";
import { bollinger, ema, type Num } from "@/lib/charts/indicators";
import type { ChartCandle, ChartTime } from "@/lib/charts/types";

/** Custom squeeze proxy defaults. This is not Homily's proprietary Volatility Hole. */
export const SQUEEZE_BB_PERIOD = 20;
export const SQUEEZE_BB_MULT = 2;
export const SQUEEZE_KC_PERIOD = 20;
export const SQUEEZE_KC_ATR_PERIOD = 20;
export const SQUEEZE_KC_MULT = 1.5;
export const SQUEEZE_ATR_PERIOD = 14;
export const SQUEEZE_ATR_LOOKBACK = 100;
export const SQUEEZE_ATR_PERCENTILE = 0.2;
export const SQUEEZE_MIN_RUN = 3;

export type SqueezeRibbonBias = "blue" | "red";

export type SqueezeZone = {
  startTime: ChartTime;
  endTime: ChartTime;
  low: number;
  high: number;
  /** Blue ribbon = downtrend / bottoming zone. Red ribbon = uptrend / topping zone. */
  ribbon: SqueezeRibbonBias;
};

export type Keltner = {
  middle: Num[];
  upper: Num[];
  lower: Num[];
};

export type SqueezeBarFlags = {
  bbInsideKc: boolean;
  atrQuiet: boolean;
  compressed: boolean;
  nearRibbon: boolean;
  qualifies: boolean;
};

function finite(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value);
}

/** True range. The first bar uses high − low. */
export function trueRange(bars: readonly Pick<ChartCandle, "high" | "low" | "close">[]): number[] {
  return bars.map((bar, i) => {
    const range = bar.high - bar.low;
    if (i === 0) return range;
    const prev = bars[i - 1]!.close;
    return Math.max(range, Math.abs(bar.high - prev), Math.abs(bar.low - prev));
  });
}

/** Wilder ATR. Null until `period` true-range values exist. */
export function atr(bars: readonly Pick<ChartCandle, "high" | "low" | "close">[], period: number): Num[] {
  const out: Num[] = bars.map(() => null);
  if (period < 1 || bars.length < period) return out;
  const tr = trueRange(bars);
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

/** Keltner Channel: EMA(close, 20) ± 1.5 × ATR(20). */
export function keltner(
  bars: readonly Pick<ChartCandle, "high" | "low" | "close">[],
  period = SQUEEZE_KC_PERIOD,
  atrPeriod = SQUEEZE_KC_ATR_PERIOD,
  mult = SQUEEZE_KC_MULT,
): Keltner {
  const closes = bars.map((bar) => bar.close);
  const middle = ema(closes, period);
  const range = atr(bars, atrPeriod);
  const upper: Num[] = bars.map(() => null);
  const lower: Num[] = bars.map(() => null);
  for (let i = 0; i < bars.length; i++) {
    const mid = middle[i];
    const width = range[i];
    if (!finite(mid) || !finite(width)) continue;
    upper[i] = mid + mult * width;
    lower[i] = mid - mult * width;
  }
  return { middle, upper, lower };
}

/**
 * Rolling ATR percentile rank in `[0, 1]`.
 * Rank is the share of the lookback window whose ATR is ≤ the current ATR.
 */
export function atrPercentile(atrValues: readonly Num[], lookback = SQUEEZE_ATR_LOOKBACK): Num[] {
  const out: Num[] = atrValues.map(() => null);
  if (lookback < 2) return out;
  for (let i = 0; i < atrValues.length; i++) {
    const current = atrValues[i];
    if (!finite(current) || i + 1 < lookback) continue;
    let counted = 0;
    let atOrBelow = 0;
    for (let j = i - lookback + 1; j <= i; j++) {
      const value = atrValues[j];
      if (!finite(value)) {
        counted = 0;
        break;
      }
      counted += 1;
      if (value <= current) atOrBelow += 1;
    }
    if (counted === lookback) out[i] = atOrBelow / counted;
  }
  return out;
}

export function bbInsideKeltner(
  bbUpper: number | null,
  bbLower: number | null,
  kcUpper: number | null,
  kcLower: number | null,
): boolean {
  return finite(bbUpper) && finite(bbLower) && finite(kcUpper) && finite(kcLower) && bbUpper < kcUpper && bbLower > kcLower;
}

function ribbonBand(point: BbeRibbonPoint | undefined): { lo: number; hi: number } | null {
  if (!point || !finite(point.fast) || !finite(point.slow)) return null;
  return { lo: Math.min(point.fast, point.slow), hi: Math.max(point.fast, point.slow) };
}

function nearOrInsideRibbon(
  bar: Pick<ChartCandle, "high" | "low" | "close">,
  ribbon: BbeRibbonPoint | undefined,
  pad: number,
): boolean {
  const band = ribbonBand(ribbon);
  if (!band) return false;
  if (bar.low <= band.hi && bar.high >= band.lo) return true;
  const reach = Number.isFinite(pad) && pad > 0 ? pad : Math.max(band.hi - band.lo, 0);
  return bar.high >= band.lo - reach && bar.low <= band.hi + reach;
}

function ribbonActive(point: BbeRibbonPoint | undefined): boolean {
  return Boolean(point && point.bull != null && ribbonBand(point));
}

/** Per-bar squeeze flags used by detection and unit tests. */
export function squeezeBarFlags(candles: readonly ChartCandle[]): SqueezeBarFlags[] {
  const closes = candles.map((bar) => bar.close);
  const bb = bollinger(closes, SQUEEZE_BB_PERIOD, SQUEEZE_BB_MULT);
  const kc = keltner(candles);
  const atr14 = atr(candles, SQUEEZE_ATR_PERIOD);
  const percentile = atrPercentile(atr14, SQUEEZE_ATR_LOOKBACK);
  const ribbon = bbeRibbon(candles);
  const flags: SqueezeBarFlags[] = [];
  let extending = false;
  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i]!;
    const inside = bbInsideKeltner(bb.upper[i] ?? null, bb.lower[i] ?? null, kc.upper[i] ?? null, kc.lower[i] ?? null);
    const rank = percentile[i];
    const quiet = finite(rank) && rank < SQUEEZE_ATR_PERCENTILE;
    const compressed = inside || quiet;
    const pad = atr14[i] ?? 0;
    const near = nearOrInsideRibbon(bar, ribbon[i], pad ?? 0);
    const active = ribbonActive(ribbon[i]);
    const qualifies: boolean = compressed && (near || (extending && active));
    flags.push({ bbInsideKc: inside, atrQuiet: quiet, compressed, nearRibbon: near, qualifies });
    extending = qualifies;
  }
  return flags;
}

function zoneRibbon(ribbon: readonly BbeRibbonPoint[], from: number, to: number): SqueezeRibbonBias | null {
  let blue = 0;
  let red = 0;
  let last: SqueezeRibbonBias | null = null;
  for (let i = from; i <= to; i++) {
    const bull = ribbon[i]?.bull;
    if (bull == null) continue;
    if (bull) {
      red += 1;
      last = "red";
    } else {
      blue += 1;
      last = "blue";
    }
  }
  if (blue === 0 && red === 0) return last;
  if (blue > red) return "blue";
  if (red > blue) return "red";
  return last;
}

/** Group contiguous qualifying bars into discrete squeeze zones. Runs shorter than `minRun` are dropped. */
export function groupSqueezeZones(
  candles: readonly ChartCandle[],
  qualifies: readonly boolean[],
  ribbon: readonly BbeRibbonPoint[],
  minRun = SQUEEZE_MIN_RUN,
): SqueezeZone[] {
  const zones: SqueezeZone[] = [];
  let start = -1;
  const flush = (end: number) => {
    if (start < 0) return;
    const length = end - start + 1;
    if (length >= minRun) {
      let low = Infinity;
      let high = -Infinity;
      for (let i = start; i <= end; i++) {
        low = Math.min(low, candles[i]!.low);
        high = Math.max(high, candles[i]!.high);
      }
      const bias = zoneRibbon(ribbon, start, end);
      const first = candles[start];
      const last = candles[end];
      if (bias && first && last && Number.isFinite(low) && Number.isFinite(high)) {
        zones.push({
          startTime: first.time,
          endTime: last.time,
          low,
          high,
          ribbon: bias,
        });
      }
    }
    start = -1;
  };
  for (let i = 0; i < candles.length; i++) {
    if (qualifies[i]) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      flush(i - 1);
    }
  }
  if (start >= 0) flush(candles.length - 1);
  return zones;
}

/**
 * Detect custom squeeze / exhaustion zones.
 * Empty or short series return no zones. This is a BB/KC/ATR proxy, not Homily Volatility Hole.
 */
export function squeezeZones(candles: readonly ChartCandle[]): SqueezeZone[] {
  if (candles.length < SQUEEZE_BB_PERIOD) return [];
  const flags = squeezeBarFlags(candles);
  return groupSqueezeZones(
    candles,
    flags.map((row) => row.qualifies),
    bbeRibbon(candles),
  );
}
