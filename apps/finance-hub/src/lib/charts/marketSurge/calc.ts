import { sma } from "@/lib/charts/indicators";
import type { ChartCandle, ChartTime } from "@/lib/charts/types";

export const ATR_PERIOD = 21;
export const WEEK52_BARS = 252;
export const VOLUME_SMA_PERIOD = 50;
export const SWING_LOOKBACK = 5;
export const BUY_ZONE_PCT = 0.05;
export const RS_WINDOWS = { m3: 63, m6: 126, m12: 252 } as const;

export type Num = number | null;

export type SwingPivot = {
  index: number;
  time: ChartTime;
  price: number;
  kind: "high" | "low";
};

export type BuyZone = {
  pivot: number;
  low: number;
  high: number;
};

export type RsBadge = {
  window: "3M" | "6M" | "12M";
  bars: number;
  tickerReturn: number | null;
  spyReturn: number | null;
  excessReturn: number | null;
  ratio: number | null;
};

export type RsPoint = {
  time: ChartTime;
  value: number;
};

function lastFinite(values: readonly Num[]): number | null {
  for (let i = values.length - 1; i >= 0; i--) {
    const value = values[i];
    if (value != null && Number.isFinite(value)) return value;
  }
  return null;
}

function dateKey(time: ChartTime): string | null {
  if (typeof time === "string" && /^\d{4}-\d{2}-\d{2}$/.test(time)) return time;
  if (typeof time === "number" && Number.isFinite(time)) {
    return new Date(time * 1000).toISOString().slice(0, 10);
  }
  return null;
}

/** True range using the prior close when it exists. */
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

/** Latest 21-day ATR as a percent of the latest close. */
export function atr21Percent(candles: readonly ChartCandle[]): number | null {
  if (candles.length < ATR_PERIOD) return null;
  const last = candles[candles.length - 1];
  if (!last || !(last.close > 0)) return null;
  const value = lastFinite(atr(candles, ATR_PERIOD));
  if (value == null) return null;
  return (value / last.close) * 100;
}

/** How far the latest close sits below the 52-week high, in percent. */
export function pctOff52wHigh(candles: readonly ChartCandle[]): number | null {
  if (candles.length === 0) return null;
  const last = candles[candles.length - 1];
  if (!last || !(last.close > 0)) return null;
  const start = Math.max(0, candles.length - WEEK52_BARS);
  let high = -Infinity;
  for (let i = start; i < candles.length; i++) {
    const bar = candles[i]!;
    if (Number.isFinite(bar.high) && bar.high > high) high = bar.high;
  }
  if (!(high > 0) || !Number.isFinite(high)) return null;
  return ((high - last.close) / high) * 100;
}

/** 50-bar SMA of volume. Null until 50 finite volume prints exist. */
export function volumeSma50(candles: readonly ChartCandle[]): Num[] {
  return sma(
    candles.map((bar) => (Number.isFinite(bar.volume) ? bar.volume : 0)),
    VOLUME_SMA_PERIOD,
  );
}

/**
 * Latest volume versus the 50-day average, in percent.
 * 0 means volume equals the average; +50 means 50% above average.
 */
export function volVs50dAvgPct(candles: readonly ChartCandle[]): number | null {
  if (candles.length < VOLUME_SMA_PERIOD) return null;
  const last = candles[candles.length - 1];
  const avg = lastFinite(volumeSma50(candles));
  if (!last || avg == null || !(avg > 0) || !Number.isFinite(last.volume)) return null;
  return (last.volume / avg - 1) * 100;
}

/**
 * MarketSurge up day: close at or above the prior close.
 * The first bar falls back to close at or above the open.
 */
export function marketSurgeUpDay(bar: Pick<ChartCandle, "open" | "close">, prevClose: number | null): boolean {
  if (prevClose != null && Number.isFinite(prevClose)) return bar.close >= prevClose;
  return bar.close >= bar.open;
}

export function marketSurgeVolumeFlags(candles: readonly ChartCandle[]): boolean[] {
  return candles.map((bar, i) => marketSurgeUpDay(bar, i > 0 ? candles[i - 1]!.close : null));
}

function closeByDate(candles: readonly ChartCandle[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const bar of candles) {
    const key = dateKey(bar.time);
    if (!key || !(bar.close > 0) || !Number.isFinite(bar.close)) continue;
    map.set(key, bar.close);
  }
  return map;
}

/** Ticker close / SPY close on shared dates. Empty when SPY is missing. */
export function relativeStrengthSeries(
  ticker: readonly ChartCandle[],
  spy: readonly ChartCandle[],
): RsPoint[] {
  if (ticker.length === 0 || spy.length === 0) return [];
  const spyCloses = closeByDate(spy);
  const out: RsPoint[] = [];
  for (const bar of ticker) {
    const key = dateKey(bar.time);
    if (!key || !(bar.close > 0)) continue;
    const spyClose = spyCloses.get(key);
    if (spyClose == null || !(spyClose > 0)) continue;
    out.push({ time: bar.time, value: bar.close / spyClose });
  }
  return out;
}

function windowReturn(candles: readonly ChartCandle[], bars: number): number | null {
  if (candles.length <= bars) return null;
  const last = candles[candles.length - 1];
  const prior = candles[candles.length - 1 - bars];
  if (!last || !prior || !(prior.close > 0) || !Number.isFinite(last.close)) return null;
  return last.close / prior.close - 1;
}

function alignedWindowReturn(
  ticker: readonly ChartCandle[],
  spy: readonly ChartCandle[],
  bars: number,
): { tickerReturn: number | null; spyReturn: number | null } {
  const spyCloses = closeByDate(spy);
  const aligned: Array<{ ticker: number; spy: number }> = [];
  for (const bar of ticker) {
    const key = dateKey(bar.time);
    if (!key || !(bar.close > 0)) continue;
    const spyClose = spyCloses.get(key);
    if (spyClose == null || !(spyClose > 0)) continue;
    aligned.push({ ticker: bar.close, spy: spyClose });
  }
  if (aligned.length <= bars) return { tickerReturn: null, spyReturn: null };
  const last = aligned[aligned.length - 1]!;
  const prior = aligned[aligned.length - 1 - bars]!;
  return {
    tickerReturn: last.ticker / prior.ticker - 1,
    spyReturn: last.spy / prior.spy - 1,
  };
}

/** 3M / 6M / 12M relative-strength return and ratio badges. */
export function rsReturnBadges(ticker: readonly ChartCandle[], spy: readonly ChartCandle[]): RsBadge[] {
  const windows: Array<{ window: RsBadge["window"]; bars: number }> = [
    { window: "3M", bars: RS_WINDOWS.m3 },
    { window: "6M", bars: RS_WINDOWS.m6 },
    { window: "12M", bars: RS_WINDOWS.m12 },
  ];
  return windows.map(({ window, bars }) => {
    const aligned = alignedWindowReturn(ticker, spy, bars);
    const tickerReturn = aligned.tickerReturn ?? windowReturn(ticker, bars);
    const spyReturn = aligned.spyReturn;
    const excessReturn = tickerReturn != null && spyReturn != null ? tickerReturn - spyReturn : null;
    const ratio =
      tickerReturn != null && spyReturn != null && spyReturn !== -1 ? (1 + tickerReturn) / (1 + spyReturn) : null;
    return { window, bars, tickerReturn, spyReturn, excessReturn, ratio };
  });
}

function isSwingHigh(candles: readonly ChartCandle[], index: number, lookback: number): boolean {
  const price = candles[index]!.high;
  if (!Number.isFinite(price)) return false;
  for (let i = index - lookback; i <= index + lookback; i++) {
    if (i === index) continue;
    if (candles[i]!.high > price) return false;
  }
  return true;
}

function isSwingLow(candles: readonly ChartCandle[], index: number, lookback: number): boolean {
  const price = candles[index]!.low;
  if (!Number.isFinite(price)) return false;
  for (let i = index - lookback; i <= index + lookback; i++) {
    if (i === index) continue;
    if (candles[i]!.low < price) return false;
  }
  return true;
}

/** Local swing highs and lows. The last `lookback` bars cannot confirm a pivot yet. */
export function swingPivots(candles: readonly ChartCandle[], lookback = SWING_LOOKBACK): SwingPivot[] {
  const out: SwingPivot[] = [];
  if (lookback < 1 || candles.length < lookback * 2 + 1) return out;
  for (let i = lookback; i < candles.length - lookback; i++) {
    const bar = candles[i]!;
    if (isSwingHigh(candles, i, lookback)) {
      out.push({ index: i, time: bar.time, price: bar.high, kind: "high" });
    } else if (isSwingLow(candles, i, lookback)) {
      out.push({ index: i, time: bar.time, price: bar.low, kind: "low" });
    }
  }
  return out;
}

/**
 * Keep the more significant pivot when two labels would sit on neighboring bars.
 * Alternating highs and lows stay; same-kind neighbors keep the more extreme print.
 */
export function nonOverlappingPivots(pivots: readonly SwingPivot[], minBars = 3): SwingPivot[] {
  const out: SwingPivot[] = [];
  for (const pivot of pivots) {
    const prev = out[out.length - 1];
    if (!prev) {
      out.push(pivot);
      continue;
    }
    if (pivot.index - prev.index < minBars) {
      if (prev.kind === pivot.kind) {
        const better = pivot.kind === "high" ? pivot.price >= prev.price : pivot.price <= prev.price;
        if (better) out[out.length - 1] = pivot;
      }
      continue;
    }
    out.push(pivot);
  }
  return out;
}

export function buyZoneBounds(pivot: number): BuyZone | null {
  if (!(pivot > 0) || !Number.isFinite(pivot)) return null;
  return { pivot, low: pivot, high: pivot * (1 + BUY_ZONE_PCT) };
}

/**
 * Active IBD-style pivot: the most recent swing high that price has not already
 * left more than 5% above, otherwise the latest swing high.
 */
export function activePivot(candles: readonly ChartCandle[], lookback = SWING_LOOKBACK): BuyZone | null {
  const highs = nonOverlappingPivots(swingPivots(candles, lookback)).filter((pivot) => pivot.kind === "high");
  if (highs.length === 0) return null;
  const last = candles[candles.length - 1];
  const close = last?.close;
  for (let i = highs.length - 1; i >= 0; i--) {
    const zone = buyZoneBounds(highs[i]!.price);
    if (!zone) continue;
    if (close == null || close <= zone.high * 1.02) return zone;
  }
  return buyZoneBounds(highs[highs.length - 1]!.price);
}

/** Map an RS value onto an independent overlay band. Never uses the price scale. */
export function mapOverlayY(value: number, min: number, max: number, top: number, bottom: number): number | null {
  if (![value, min, max, top, bottom].every((n) => Number.isFinite(n))) return null;
  if (max === min) return (top + bottom) / 2;
  const t = (value - min) / (max - min);
  return bottom - t * (bottom - top);
}

export function overlayRange(values: readonly number[]): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  if (min === max) {
    const pad = Math.abs(min) * 0.01 || 0.01;
    return { min: min - pad, max: max + pad };
  }
  const pad = (max - min) * 0.08;
  return { min: min - pad, max: max + pad };
}

export function daysUntil(isoDate: string, todayIso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate) || !/^\d{4}-\d{2}-\d{2}$/.test(todayIso)) return null;
  const target = Date.parse(`${isoDate}T12:00:00Z`);
  const today = Date.parse(`${todayIso}T12:00:00Z`);
  if (!Number.isFinite(target) || !Number.isFinite(today)) return null;
  return Math.round((target - today) / 86_400_000);
}

export function nextEarningsDate(dates: readonly string[], todayIso: string): string | null {
  const upcoming = dates.filter((date) => date >= todayIso).sort();
  return upcoming[0] ?? null;
}

function timeMs(time: ChartTime): number | null {
  if (typeof time === "string" && /^\d{4}-\d{2}-\d{2}$/.test(time)) {
    const ms = Date.parse(`${time}T12:00:00Z`);
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof time === "number" && Number.isFinite(time)) return time * 1000;
  return null;
}

/** Map stored earnings dates onto the nearest chart bar, within `windowDays`. */
export function earningsMarkerTimes(
  candleTimes: readonly ChartTime[],
  dates: readonly string[],
  windowDays = 4,
): ChartTime[] {
  const bars = candleTimes
    .map((time) => ({ time, ms: timeMs(time) }))
    .filter((row): row is { time: ChartTime; ms: number } => row.ms != null);
  const out: ChartTime[] = [];
  const seen = new Set<string>();
  for (const date of dates) {
    const target = Date.parse(`${date}T12:00:00Z`);
    if (!Number.isFinite(target)) continue;
    let best: { time: ChartTime; dist: number } | null = null;
    for (const bar of bars) {
      const dist = Math.abs(bar.ms - target) / 86_400_000;
      if (dist > windowDays) continue;
      if (!best || dist < best.dist) best = { time: bar.time, dist };
    }
    if (!best) continue;
    const key = String(best.time);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(best.time);
  }
  return out;
}

export function shouldShowRelativeStrength(symbol: string, spy: readonly ChartCandle[]): boolean {
  const key = symbol.trim().toUpperCase();
  if (!key || key === "SPY") return false;
  return spy.length > 0;
}
