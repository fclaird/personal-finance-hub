import { nyParts } from "@/lib/charts/bars";
import type { ChartCandle } from "@/lib/charts/types";
import type { StorageInterval } from "@/lib/charts/yahooOhlcv";
type SchwabCandle = {
  datetime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

type SchwabPriceHistoryResp = {
  candles?: SchwabCandle[];
  empty?: boolean;
};

/**
 * Schwab daily `datetime` is epoch ms. A midnight-UTC stamp is still the previous
 * evening in New York, so that case uses the UTC date. A stamp during the New York
 * day (midnight through the close) uses the New York date.
 */
export function schwabDailySessionDate(datetimeMs: number): string {
  const ny = nyParts(datetimeMs / 1000);
  if (ny.minutes >= 16 * 60) return new Date(datetimeMs).toISOString().slice(0, 10);
  return ny.date;
}

function epochSeconds(datetime: number): number {
  if (!Number.isFinite(datetime)) return Number.NaN;
  return datetime > 1e12 ? Math.round(datetime / 1000) : Math.round(datetime);
}

export function candlesFromSchwab(rows: readonly SchwabCandle[], interval: StorageInterval): ChartCandle[] {
  const byKey = new Map<string, ChartCandle>();
  for (const row of rows) {
    if (![row.open, row.high, row.low, row.close].every((value) => typeof value === "number" && Number.isFinite(value))) continue;
    const volume = typeof row.volume === "number" && Number.isFinite(row.volume) ? row.volume : 0;
    if (interval === "1d") {
      if (!Number.isFinite(row.datetime)) continue;
      const time = schwabDailySessionDate(row.datetime);
      byKey.set(time, { time, open: row.open, high: row.high, low: row.low, close: row.close, volume });
      continue;
    }
    const time = epochSeconds(row.datetime);
    if (!Number.isFinite(time)) continue;
    byKey.set(String(time), { time, open: row.open, high: row.high, low: row.low, close: row.close, volume });
  }
  return [...byKey.values()].sort((a, b) => {
    if (typeof a.time === "number" && typeof b.time === "number") return a.time - b.time;
    return String(a.time).localeCompare(String(b.time));
  });
}

/**
 * Price history through `nowMs`. Schwab's default end is the previous close, which
 * drops today's forming bar, so `endDate` is always set.
 * 60-minute has no Schwab frequency; the caller falls back to Yahoo.
 */
export function schwabChartQuery(interval: StorageInterval, nowMs: number): URLSearchParams | null {
  if (interval === "60m") return null;
  const params = new URLSearchParams();
  params.set("endDate", String(nowMs));
  if (interval === "1d") {
    params.set("periodType", "year");
    params.set("frequencyType", "daily");
    params.set("frequency", "1");
    params.set("startDate", String(nowMs - 10 * 365 * 24 * 60 * 60 * 1000));
    return params;
  }
  params.set("periodType", "day");
  params.set("frequencyType", "minute");
  params.set("frequency", interval === "15m" ? "15" : "5");
  params.set("startDate", String(nowMs - 10 * 24 * 60 * 60 * 1000));
  params.set("needExtendedHoursData", "true");
  return params;
}

export async function fetchSchwabChartCandles(
  symbol: string,
  interval: StorageInterval,
  nowMs = Date.now(),
): Promise<ChartCandle[]> {
  const params = schwabChartQuery(interval, nowMs);
  if (!params) return [];
  params.set("symbol", symbol.trim().toUpperCase());
  const { schwabMarketFetch } = await import("@/lib/schwab/client");
  const data = await schwabMarketFetch<SchwabPriceHistoryResp>(`/pricehistory?${params.toString()}`);
  return candlesFromSchwab(data.candles ?? [], interval);
}
