import type { ChartCandle } from "@/lib/charts/types";

import { PHONE_STALE_MS, YAHOO_CACHE_MS, YAHOO_KV_WRITE_MS, type PhoneInterval, type PhoneSeries } from "@/lib/phoneCharts/protocol";

export function seriesAgeMs(asOf: string, now: number): number | null {
  const parsed = Date.parse(asOf);
  if (!Number.isFinite(parsed)) return null;
  const age = now - parsed;
  if (!Number.isFinite(age) || age < 0) return null;
  return age;
}

/** Younger of the series timestamp and the push that delivered it. */
export function newerStamp(seriesAsOf: string, pushedAt: string | null | undefined): string {
  if (!pushedAt) return seriesAsOf;
  const seriesMs = Date.parse(seriesAsOf);
  const pushedMs = Date.parse(pushedAt);
  if (!Number.isFinite(pushedMs)) return seriesAsOf;
  if (!Number.isFinite(seriesMs)) return pushedAt;
  return pushedMs > seriesMs ? pushedAt : seriesAsOf;
}

/**
 * A series the Bridge just pushed is fresh even when its candle-cache
 * `fetched_at` is older than the interval window. Missing bars are not fresh.
 */
export function bridgeSeriesFresh(
  series: PhoneSeries | null,
  interval: PhoneInterval,
  now: number,
  pushedAt: string | null = null,
): boolean {
  if (!series || series.bars.length === 0) return false;
  const ages = [seriesAgeMs(series.asOf, now), pushedAt ? seriesAgeMs(pushedAt, now) : null].filter(
    (age): age is number => age != null,
  );
  if (ages.length === 0) return false;
  return Math.min(...ages) < PHONE_STALE_MS[interval];
}

export function yahooCacheFresh(series: PhoneSeries | null, now: number): boolean {
  if (!series || series.bars.length === 0) return false;
  const age = seriesAgeMs(series.asOf, now);
  if (age == null) return false;
  return age < YAHOO_CACHE_MS;
}

/** Missing, or last written at least six hours ago. A fresher value is served without another put. */
export function yahooKvNeedsWrite(series: PhoneSeries | null, now: number): boolean {
  if (!series || series.bars.length === 0) return true;
  const age = seriesAgeMs(series.asOf, now);
  if (age == null) return true;
  return age >= YAHOO_KV_WRITE_MS;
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
  /** Manifest time of the push that stored `bridge`. */
  pushedAt?: string | null;
}): CandleChoice {
  if (bridgeSeriesFresh(input.bridge, input.interval, input.now, input.pushedAt) && input.bridge) {
    return {
      source: "bridge",
      asOf: newerStamp(input.bridge.asOf, input.pushedAt),
      bars: input.bridge.bars,
      fetchYahoo: false,
    };
  }
  if (yahooCacheFresh(input.yahoo, input.now) && input.yahoo) {
    return { source: "yahoo", asOf: input.yahoo.asOf, bars: input.yahoo.bars, fetchYahoo: false };
  }
  return { source: "miss", asOf: null, bars: [], fetchYahoo: true };
}
