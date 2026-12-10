import type Database from "better-sqlite3";

import { aggregateCandles } from "@/lib/charts/bars";
import { readCacheMeta, readStoredCandles } from "@/lib/charts/candleStore";
import type { ChartCandle } from "@/lib/charts/types";
import type { StorageInterval } from "@/lib/charts/yahooOhlcv";

import { capBars, PHONE_INTERVALS, type PhoneCandleBook, type PhoneInterval, type PhoneSeries } from "@/lib/phoneCharts/protocol";

function storageFor(interval: PhoneInterval): StorageInterval {
  if (interval === "1wk" || interval === "1mo") return "1d";
  return interval;
}

function viewFor(interval: PhoneInterval, stored: readonly ChartCandle[]): ChartCandle[] {
  if (interval === "1wk" || interval === "1mo") return aggregateCandles(stored, interval);
  return stored.slice();
}

/** Cached Bridge candles only. Missing series are left out so the phone can ask Yahoo. */
export function loadPhoneCandles(db: Database.Database, symbols: readonly string[]): PhoneCandleBook {
  const book: PhoneCandleBook = {};
  for (const symbol of symbols) {
    const series: Partial<Record<PhoneInterval, PhoneSeries>> = {};
    for (const interval of PHONE_INTERVALS) {
      const storage = storageFor(interval);
      const stored = readStoredCandles(db, symbol, storage);
      if (stored.length === 0) continue;
      const meta = readCacheMeta(db, symbol, storage);
      const bars = capBars(viewFor(interval, stored), interval);
      if (bars.length === 0 || !meta?.fetchedAt) continue;
      series[interval] = { asOf: meta.fetchedAt, bars };
    }
    if (Object.keys(series).length > 0) book[symbol] = series;
  }
  return book;
}
