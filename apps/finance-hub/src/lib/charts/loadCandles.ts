import type Database from "better-sqlite3";

import { withDeadline } from "@/lib/async/deadline";
import { aggregateCandles, nyParts } from "@/lib/charts/bars";
import { cacheIsFresh, readCacheMeta, readStoredCandles, writeStoredCandles } from "@/lib/charts/candleStore";
import { withoutTrailingUnalignedQuote } from "@/lib/charts/intradayAlign";
import { fetchSchwabChartCandles } from "@/lib/charts/schwabOhlcv";
import type { ChartCandle, ChartInterval, ChartQuoteMeta } from "@/lib/charts/types";
import { fetchYahooOhlcv, type StorageInterval } from "@/lib/charts/yahooOhlcv";
import { logError } from "@/lib/log";
import { isNyseHolidayYmd, isUsEquityRegularSessionOpen, nyYmd } from "@/lib/market/usEquitySession";

export type ChartLoad = {
  symbol: string;
  interval: ChartInterval;
  candles: ChartCandle[];
  meta: ChartQuoteMeta;
  fromCache: boolean;
  /** True when the response is stored candles because the live fetch did not finish. */
  stale: boolean;
};

/** Schwab price history shares a queue with the scheduler. Do not wait on it past this. */
export const CHART_REFRESH_TIMEOUT_MS = 20_000;

const EMPTY_META: ChartQuoteMeta = {
  name: null,
  exchange: null,
  currency: null,
  marketState: null,
  previousClose: null,
  postMarket: null,
  preMarket: null,
  timezone: null,
};

function storageFor(interval: ChartInterval): StorageInterval {
  if (interval === "1wk" || interval === "1mo") return "1d";
  return interval;
}

export type ChartCandleSource = {
  now?: () => number;
  fetchSchwab?: (symbol: string, interval: StorageInterval, nowMs: number) => Promise<ChartCandle[]>;
  fetchYahoo?: (symbol: string, interval: StorageInterval) => Promise<{ candles: ChartCandle[]; meta: ChartQuoteMeta }>;
  /** Test seam. Production uses CHART_REFRESH_TIMEOUT_MS. */
  timeoutMs?: number;
};

/** True while a live session should have a bar from the last few minutes, or the last bar is today's daily. */
export function candlesAreCurrent(bars: readonly ChartCandle[], interval: StorageInterval, nowMs: number): boolean {
  const last = bars[bars.length - 1];
  if (!last) return false;
  const now = new Date(nowMs);
  if (interval === "1d") {
    if (typeof last.time !== "string") return false;
    const today = nyYmd(now);
    if (sessionIsLive(now)) return last.time >= today;
    const ageDays = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${last.time}T00:00:00Z`)) / (24 * 60 * 60 * 1000);
    return Number.isFinite(ageDays) && ageDays >= 0 && ageDays <= 4;
  }
  if (typeof last.time !== "number") return false;
  const ageSec = nowMs / 1000 - last.time;
  if (ageSec < -120) return false;
  if (sessionIsLive(now)) return ageSec <= (interval === "60m" ? 75 * 60 : 20 * 60);
  return ageSec <= 4 * 24 * 60 * 60;
}

function sessionIsLive(now: Date): boolean {
  if (isUsEquityRegularSessionOpen(now)) return true;
  const parts = nyParts(now.getTime() / 1000);
  const weekend = parts.weekday === "Sat" || parts.weekday === "Sun";
  if (weekend || isNyseHolidayYmd(parts.date)) return false;
  if (parts.minutes >= 4 * 60 && parts.minutes < 9 * 60 + 30) return true;
  return parts.minutes >= 16 * 60 && parts.minutes < 20 * 60;
}

const inflight = new Map<string, Promise<{ candles: ChartCandle[]; meta: ChartQuoteMeta }>>();

async function refreshOnce(
  db: Database.Database,
  symbol: string,
  storage: StorageInterval,
  cached: ChartCandle[],
  meta: ChartQuoteMeta,
  nowMs: number,
  source: ChartCandleSource,
): Promise<{ candles: ChartCandle[]; meta: ChartQuoteMeta }> {
  const fetchSchwab = source.fetchSchwab ?? fetchSchwabChartCandles;
  const fetchYahoo = source.fetchYahoo ?? fetchYahooOhlcv;
  try {
    const schwab = withoutTrailingUnalignedQuote(await fetchSchwab(symbol, storage, nowMs), storage);
    if (candlesAreCurrent(schwab, storage, nowMs)) {
      writeStoredCandles(db, symbol, storage, schwab, meta, new Date(nowMs).toISOString());
      return { candles: readStoredCandles(db, symbol, storage), meta };
    }
  } catch (error) {
    logError(`chart_schwab_${symbol}_${storage}`, error);
  }
  const fetched = await fetchYahoo(symbol, storage);
  const yahooCandles = withoutTrailingUnalignedQuote(fetched.candles, storage);
  if (yahooCandles.length > 0) {
    writeStoredCandles(db, symbol, storage, yahooCandles, fetched.meta, new Date(nowMs).toISOString());
    return { candles: readStoredCandles(db, symbol, storage), meta: fetched.meta };
  }
  return { candles: cached, meta };
}

async function refreshMerged(
  db: Database.Database,
  symbol: string,
  storage: StorageInterval,
  cached: ChartCandle[],
  meta: ChartQuoteMeta,
  nowMs: number,
  source: ChartCandleSource,
): Promise<{ candles: ChartCandle[]; meta: ChartQuoteMeta }> {
  const dedupe = source.fetchSchwab == null && source.fetchYahoo == null;
  if (!dedupe) return refreshOnce(db, symbol, storage, cached, meta, nowMs, source);
  const key = `${symbol}:${storage}`;
  const existing = inflight.get(key);
  if (existing) return existing;
  const job = refreshOnce(db, symbol, storage, cached, meta, nowMs, source).finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, job);
  return job;
}

/**
 * Desktop chart path. A stale cache is refreshed and merged: Schwab price history
 * first (through now, so the forming bar is included), then Yahoo when Schwab is
 * missing or still behind.
 */
export async function loadChartCandles(
  db: Database.Database,
  symbol: string,
  interval: ChartInterval,
  source: ChartCandleSource = {},
): Promise<ChartLoad> {
  const storage = storageFor(interval);
  const cached = readStoredCandles(db, symbol, storage);
  const metaRow = readCacheMeta(db, symbol, storage);
  const nowMs = source.now?.() ?? Date.now();
  let candles = cached;
  let meta = metaRow?.meta ?? EMPTY_META;
  let fromCache = true;
  let stale = false;
  if (!cacheIsFresh(metaRow?.fetchedAt ?? null, storage, nowMs) || cached.length === 0) {
    try {
      const fetched = await withDeadline(source.timeoutMs ?? CHART_REFRESH_TIMEOUT_MS, () =>
        refreshMerged(db, symbol, storage, cached, meta, nowMs, source),
      );
      if (fetched.candles !== cached) {
        candles = fetched.candles;
        meta = fetched.meta;
        fromCache = false;
      } else if (cached.length > 0) {
        stale = true;
      }
    } catch (error) {
      logError(`chart_yahoo_${symbol}_${storage}`, error);
      if (candles.length === 0) throw error;
      stale = true;
    }
  }
  const view = interval === "1wk" || interval === "1mo" ? aggregateCandles(candles, interval) : candles;
  return { symbol, interval, candles: view, meta, fromCache, stale };
}
