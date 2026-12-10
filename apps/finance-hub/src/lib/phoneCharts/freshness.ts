import type { ChartCandle } from "@/lib/charts/types";

import { PHONE_STALE_MS, YAHOO_CACHE_MS, type PhoneInterval, type PhoneSeries } from "@/lib/phoneCharts/protocol";

export function seriesAgeMs(asOf: string, now: number): number | null {
  const parsed = Date.parse(asOf);
  if (!Number.isFinite(parsed)) return null;
  const age = now - parsed;
  if (!Number.isFinite(age) || age < 0) return null;
  return age;
}

export function bridgeSeriesFresh(series: PhoneSeries | null, interval: PhoneInterval, now: number): boolean {
  if (!series || series.bars.length === 0) return false;
  const age = seriesAgeMs(series.asOf, now);
  if (age == null) return false;
  return age < PHONE_STALE_MS[interval];
}

export function yahooCacheFresh(series: PhoneSeries | null, now: number): boolean {
  if (!series || series.bars.length === 0) return false;
  const age = seriesAgeMs(series.asOf, now);
  if (age == null) return false;
  return age < YAHOO_CACHE_MS;
}

export type CandleChoice =
  | { source: "bridge" | "yahoo"; asOf: string; bars: ChartCandle[]; fetchYahoo: false }
  | { source: "miss"; asOf: null; bars: ChartCandle[]; fetchYahoo: true };

/**
 * Pushed Bridge candles win while they are fresh.
 * A miss or a stale series uses the Yahoo cache when that cache is under two minutes old,
 * and otherwise asks the caller to fetch Yahoo.
 */
export function chooseCandleSource(input: {
  interval: PhoneInterval;
  now: number;
  bridge: PhoneSeries | null;
  yahoo: PhoneSeries | null;
}): CandleChoice {
  if (bridgeSeriesFresh(input.bridge, input.interval, input.now) && input.bridge) {
    return { source: "bridge", asOf: input.bridge.asOf, bars: input.bridge.bars, fetchYahoo: false };
  }
  if (yahooCacheFresh(input.yahoo, input.now) && input.yahoo) {
    return { source: "yahoo", asOf: input.yahoo.asOf, bars: input.yahoo.bars, fetchYahoo: false };
  }
  return { source: "miss", asOf: null, bars: [], fetchYahoo: true };
}
