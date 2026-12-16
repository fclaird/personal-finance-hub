import type { ChartTime } from "@/lib/charts/types";

/**
 * Seconds between aligned opens.
 * 60m bars are 30 minutes apart: extended hours print on the hour, the regular
 * session on the half hour. Both land on a 1800-second UTC grid because the
 * New York offset is a whole number of hours. 5m is 300 seconds, 15m is 900.
 */
const STEP_SECONDS: Record<string, number> = {
  "5m": 5 * 60,
  "15m": 15 * 60,
  "60m": 30 * 60,
};

export function intradayStepSeconds(interval: string): number | null {
  return STEP_SECONDS[interval] ?? null;
}

function onGrid(time: ChartTime, step: number): boolean {
  return typeof time === "number" && Number.isFinite(time) && time % step === 0;
}

/**
 * Keep intraday bars whose open is on the interval grid.
 * Daily, weekly, and monthly bars are returned as given.
 * Volume is ignored: an extended-hours bar can be on-grid with volume 0.
 */
export function alignedIntradayCandles<T extends { time: ChartTime }>(candles: readonly T[], interval: string): T[] {
  const step = intradayStepSeconds(interval);
  if (step == null) return candles as T[];
  const kept: T[] = [];
  for (const bar of candles) {
    if (onGrid(bar.time, step)) kept.push(bar);
  }
  return kept;
}

/**
 * Yahoo's intraday chart appends one quote print at the current second.
 * Drop that trailing bar before it is upserted. Older off-grid rows already
 * in the cache are left in place and hidden on read.
 */
export function withoutTrailingUnalignedQuote<T extends { time: ChartTime }>(candles: readonly T[], interval: string): readonly T[] {
  const step = intradayStepSeconds(interval);
  if (step == null || candles.length === 0) return candles;
  const last = candles[candles.length - 1]!;
  if (typeof last.time === "number" && Number.isFinite(last.time) && !onGrid(last.time, step)) {
    return candles.slice(0, -1);
  }
  return candles;
}
