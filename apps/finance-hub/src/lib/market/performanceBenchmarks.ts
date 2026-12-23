/**
 * Performance-page benchmarks.
 * Russell 2000 uses the glance IWM symbol (Schwab). WTI, BTC, and ETH use the
 * same Yahoo symbols as the terminal glance tiles (CL=F, BTC-USD, ETH-USD).
 * DIA, VT, and AGG are Schwab ETF closes. 60/40 is a buy-and-hold blend of SPY
 * and AGG, computed on the client. There is no UST series in this app; ETH is ETH/USD.
 */

/** #0f766e with HSL lightness × 1.3 three times (about 2.2× total), so the portfolio series reads brighter than the benchmarks. */
export const PORTFOLIO_LINE_COLOR = "#3fe6d9";

export const PERFORMANCE_BENCHMARKS = [
  { id: "spy", label: "SPY", name: "S&P 500", symbol: "SPY", provider: "schwab", color: "#60a5fa", dash: "0" },
  { id: "qqq", label: "QQQ", name: "Nasdaq-100", symbol: "QQQ", provider: "schwab", color: "#c084fc", dash: "6 3" },
  { id: "iwm", label: "IWM", name: "Russell 2000", symbol: "IWM", provider: "schwab", color: "#fb7185", dash: "2 3" },
  { id: "dia", label: "DIA", name: "Dow", symbol: "DIA", provider: "schwab", color: "#fbbf24", dash: "8 3 2 3" },
  { id: "vt", label: "VT", name: "Total World", symbol: "VT", provider: "schwab", color: "#4ade80", dash: "4 2" },
  { id: "agg", label: "AGG", name: "US Bonds", symbol: "AGG", provider: "schwab", color: "#a3e635", dash: "1 3" },
  { id: "wti", label: "WTI", name: "WTI crude", symbol: "CL=F", provider: "yahoo", color: "#f59e0b", dash: "10 4" },
  { id: "btc", label: "BTC/USD", name: "Bitcoin", symbol: "BTC-USD", provider: "yahoo", color: "#f472b6", dash: "3 2" },
  { id: "eth", label: "ETH/USD", name: "Ether", symbol: "ETH-USD", provider: "yahoo", color: "#22d3ee", dash: "7 2 2 2" },
] as const;

export const SYNTHETIC_BENCHMARKS = [
  {
    id: "bal6040",
    label: "60/40",
    name: "60% SPY / 40% AGG",
    color: "#e879f9",
    dash: "5 2 1 2",
  },
] as const;

export const CUSTOM_BENCHMARK_COLORS = ["#fb923c", "#38bdf8", "#facc15", "#e2e8f0"] as const;

export const MAX_CUSTOM_BENCHMARKS = 4;

export type PerformanceBenchmark = (typeof PERFORMANCE_BENCHMARKS)[number];
export type PerformanceBenchmarkId = PerformanceBenchmark["id"];
export type ExtraPerformanceBenchmarkId = Exclude<PerformanceBenchmarkId, "spy" | "qqq">;
export type SyntheticBenchmarkId = (typeof SYNTHETIC_BENCHMARKS)[number]["id"];
export type OverlayBenchmarkId = PerformanceBenchmarkId | SyntheticBenchmarkId | `custom:${string}`;

const CUSTOM_SYMBOL = /^[A-Z][A-Z0-9.=-]{0,14}$/;

export function parseCustomBenchmarkSymbol(raw: string | null | undefined): string | null {
  const symbol = (raw ?? "").trim().toUpperCase().replace(/\./g, "-");
  if (!CUSTOM_SYMBOL.test(symbol)) return null;
  return symbol;
}

export function parseCustomBenchmarkList(raw: string | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (raw ?? "").split(",")) {
    const symbol = parseCustomBenchmarkSymbol(part);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    out.push(symbol);
    if (out.length >= MAX_CUSTOM_BENCHMARKS) break;
  }
  return out;
}

export function customBenchmarkId(symbol: string): `custom:${string}` {
  return `custom:${symbol}`;
}

export function closesFromYahooChartResult(
  result: Record<string, unknown>,
): Array<{ date: string; close: number }> {
  const timestamps = (result.timestamp as number[] | undefined) ?? [];
  const quote = (result.indicators as Record<string, unknown> | undefined)?.quote as
    | Array<Record<string, unknown>>
    | undefined;
  const closes = (quote?.[0]?.close as Array<number | null> | undefined) ?? [];
  const out: Array<{ date: string; close: number }> = [];
  for (let i = 0; i < timestamps.length; i++) {
    const ts = timestamps[i];
    const close = closes[i];
    if (ts == null || close == null || !Number.isFinite(close) || close <= 0) continue;
    out.push({ date: new Date(ts * 1000).toISOString().slice(0, 10), close });
  }
  return out;
}
