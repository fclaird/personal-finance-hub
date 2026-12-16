import { sessionDate } from "@/lib/charts/bars";
import { alignedIntradayCandles } from "@/lib/charts/intradayAlign";
import type { ChartCandle } from "@/lib/charts/types";

import { capBars, isPhoneInterval, type PhoneInterval } from "@/lib/phoneCharts/protocol";

const QUERY: Record<PhoneInterval, { interval: string; range: string; includePrePost: boolean; calendar: boolean }> = {
  "5m": { interval: "5m", range: "60d", includePrePost: true, calendar: false },
  "60m": { interval: "60m", range: "2y", includePrePost: true, calendar: false },
  "1d": { interval: "1d", range: "10y", includePrePost: false, calendar: true },
  "1wk": { interval: "1wk", range: "10y", includePrePost: false, calendar: true },
  "1mo": { interval: "1mo", range: "max", includePrePost: false, calendar: true },
};

export function phoneYahooChartUrl(symbol: string, interval: PhoneInterval): string {
  const query = QUERY[interval];
  const params = new URLSearchParams({
    interval: query.interval,
    range: query.range,
    includePrePost: query.includePrePost ? "true" : "false",
    events: "div|split",
  });
  return `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${params.toString()}`;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Turn a Yahoo chart JSON document into capped candles. Calendar bars use the New York session date. */
export function candlesFromYahooChart(payload: unknown, interval: PhoneInterval): ChartCandle[] {
  const chart = payload && typeof payload === "object" ? (payload as { chart?: { result?: unknown[] } }).chart : null;
  const result = chart?.result?.[0];
  if (!result || typeof result !== "object") return [];
  const row = result as {
    timestamp?: unknown[];
    indicators?: { quote?: Array<{ open?: unknown[]; high?: unknown[]; low?: unknown[]; close?: unknown[]; volume?: unknown[] }> };
  };
  const quote = row.indicators?.quote?.[0];
  const timestamps = row.timestamp;
  if (!quote || !Array.isArray(timestamps)) return [];
  const calendar = QUERY[interval].calendar;
  const byKey = new Map<string, ChartCandle & { ts: number }>();
  for (let i = 0; i < timestamps.length; i++) {
    const ts = num(timestamps[i]);
    const open = num(quote.open?.[i]);
    const high = num(quote.high?.[i]);
    const low = num(quote.low?.[i]);
    const close = num(quote.close?.[i]);
    if (ts == null || open == null || high == null || low == null || close == null) continue;
    const volume = num(quote.volume?.[i]) ?? 0;
    const time = calendar ? sessionDate(ts) : ts;
    byKey.set(String(time), { time, open, high, low, close, volume, ts });
  }
  const bars = [...byKey.values()]
    .sort((a, b) => a.ts - b.ts)
    .map(({ time, open, high, low, close, volume }) => ({ time, open, high, low, close, volume }));
  return capBars(alignedIntradayCandles(bars, interval), interval);
}

export async function fetchYahooCandles(symbol: string, interval: string, fetchImpl: typeof fetch = fetch): Promise<ChartCandle[] | null> {
  if (!isPhoneInterval(interval)) return null;
  const response = await fetchImpl(phoneYahooChartUrl(symbol, interval), {
    headers: {
      accept: "application/json",
      "user-agent": "Mozilla/5.0 (compatible; FinanceHubPhoneCharts/1.0)",
    },
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as unknown;
  const bars = candlesFromYahooChart(payload, interval);
  return bars.length > 0 ? bars : null;
}
