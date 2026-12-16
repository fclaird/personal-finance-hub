import type Database from "better-sqlite3";

import { aggregateCandles } from "@/lib/charts/bars";
import { readCacheMeta, readStoredCandles } from "@/lib/charts/candleStore";
import { alignedIntradayCandles } from "@/lib/charts/intradayAlign";
import { loadChartCandles, type ChartCandleSource } from "@/lib/charts/loadCandles";
import type { ChartCandle } from "@/lib/charts/types";
import type { StorageInterval } from "@/lib/charts/yahooOhlcv";

import { capBars, PHONE_INTERVALS, type PhoneCandleBook, type PhoneInterval, type PhoneQuote, type PhoneSeries } from "@/lib/phoneCharts/protocol";
import { calendarBarIsCurrent, candlePatchPrice, candlePatchTimeMs, patchLastCandle } from "@/lib/phoneCharts/readout";

const STORAGE: readonly StorageInterval[] = ["5m", "60m", "1d"];

function storageFor(interval: PhoneInterval): StorageInterval {
  if (interval === "1wk" || interval === "1mo") return "1d";
  return interval;
}

function viewFor(interval: PhoneInterval, stored: readonly ChartCandle[]): ChartCandle[] {
  if (interval === "1wk" || interval === "1mo") return aggregateCandles(stored, interval);
  return stored.slice();
}

/** Grid-aligned bars, capped. The live print is written on the last bar only when its own clock falls inside that bar. */
export function barsForPhoneInterval(
  stored: readonly ChartCandle[],
  interval: PhoneInterval,
  price: number | null,
  nowMs: number,
  priceTimeMs: number | null,
): ChartCandle[] {
  const view = alignedIntradayCandles(viewFor(interval, stored), interval);
  return patchLastCandle(capBars(view, interval), price, interval, nowMs, priceTimeMs);
}

/**
 * Last bar clock for intraday. A forming daily, weekly, or monthly bar has no clock;
 * the cache fetch time is when that bar was actually observed. A finished period uses
 * 21:00Z on its date, which sits in the New York afternoon in both EST and EDT.
 */
export function seriesDataAsOf(
  interval: PhoneInterval,
  bars: readonly ChartCandle[],
  fetchedAt: string | null,
  nowMs: number,
  observedAt: string | null = null,
): string {
  const last = bars[bars.length - 1];
  if (!last) return new Date(nowMs).toISOString();
  if (typeof last.time === "number") return new Date(last.time * 1000).toISOString();
  if (calendarBarIsCurrent(interval, last.time, nowMs)) {
    const observed = observedAt ? Date.parse(observedAt) : Number.NaN;
    if (Number.isFinite(observed) && observed <= nowMs + 5_000) return new Date(observed).toISOString();
    const fetched = fetchedAt ? Date.parse(fetchedAt) : Number.NaN;
    if (Number.isFinite(fetched) && fetched <= nowMs + 5_000) return new Date(fetched).toISOString();
    return new Date(nowMs).toISOString();
  }
  return `${last.time}T21:00:00.000Z`;
}

function recentIntradayAsOf(candles: readonly ChartCandle[] | undefined, nowMs: number): string | null {
  const last = candles?.[candles.length - 1];
  if (!last || typeof last.time !== "number") return null;
  const ageSec = nowMs / 1000 - last.time;
  if (ageSec < -120 || ageSec > 24 * 60 * 60) return null;
  return new Date(last.time * 1000).toISOString();
}

/**
 * Same refresh the desktop chart uses: merge Schwab, then Yahoo, into the SQLite cache.
 * `asOf` is the last bar (or the fetch time of a forming daily bar), never the push clock.
 */
export async function loadPhoneCandles(
  db: Database.Database,
  symbols: readonly string[],
  deps: {
    now?: number;
    quotes?: Record<string, PhoneQuote>;
    source?: ChartCandleSource;
  } = {},
): Promise<PhoneCandleBook> {
  const nowMs = deps.now ?? Date.now();
  const source: ChartCandleSource = { ...deps.source, now: () => nowMs };
  const book: PhoneCandleBook = {};
  for (const symbol of symbols) {
    const stored = new Map<StorageInterval, { candles: ChartCandle[]; fetchedAt: string | null }>();
    for (const storage of STORAGE) {
      try {
        await loadChartCandles(db, symbol, storage, source);
      } catch {
        // A failed refresh keeps whatever is already cached.
      }
      const candles = readStoredCandles(db, symbol, storage);
      if (candles.length === 0) continue;
      stored.set(storage, { candles, fetchedAt: readCacheMeta(db, symbol, storage)?.fetchedAt ?? null });
    }
    const now = new Date(nowMs);
    const quote = deps.quotes?.[symbol];
    const price = candlePatchPrice(quote, now);
    const priceTimeMs = candlePatchTimeMs(quote, now);
    const observedAt = recentIntradayAsOf(stored.get("5m")?.candles, nowMs);
    const series: Partial<Record<PhoneInterval, PhoneSeries>> = {};
    for (const interval of PHONE_INTERVALS) {
      const slot = stored.get(storageFor(interval));
      if (!slot) continue;
      const bars = barsForPhoneInterval(slot.candles, interval, price, nowMs, priceTimeMs);
      if (bars.length === 0) continue;
      series[interval] = { asOf: seriesDataAsOf(interval, bars, slot.fetchedAt, nowMs, observedAt), bars };
    }
    if (Object.keys(series).length > 0) book[symbol] = series;
  }
  return book;
}
