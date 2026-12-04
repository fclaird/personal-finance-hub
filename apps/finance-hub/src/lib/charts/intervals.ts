import type { ChartInterval } from "@/lib/charts/types";

/** Timeframes the chart picker offers, in display order. */
export const PICKER_INTERVALS: Array<{ id: ChartInterval; label: string; title: string }> = [
  { id: "5m", label: "5m", title: "5 minute (Alt+6)" },
  { id: "15m", label: "15m", title: "15 minute (Alt+5)" },
  { id: "60m", label: "1H", title: "1 hour (Alt+4)" },
  { id: "1d", label: "D", title: "Daily (D)" },
  { id: "1wk", label: "W", title: "Weekly (W)" },
  { id: "1mo", label: "M", title: "Monthly (M)" },
];

const ALIASES: Record<string, ChartInterval> = {
  "5m": "5m",
  "15m": "15m",
  "60m": "60m",
  "1h": "60m",
  "1H": "60m",
  "1d": "1d",
  "1D": "1d",
  D: "1d",
  d: "1d",
  "1wk": "1wk",
  "1w": "1wk",
  "1W": "1wk",
  W: "1wk",
  w: "1wk",
  "1mo": "1mo",
  "1M": "1mo",
  M: "1mo",
};

/** Map a query value onto a stored interval. Unknown values, including 1m, 30m, and 4h, are rejected. */
export function resolveChartInterval(raw: string): ChartInterval | null {
  const trimmed = raw.trim();
  return ALIASES[trimmed] ?? null;
}

export const CHART_INTERVAL_STORAGE_KEY = "fh.chart.interval.v1";

export function readStoredInterval(storage: { getItem(key: string): string | null }): ChartInterval {
  return resolveChartInterval(storage.getItem(CHART_INTERVAL_STORAGE_KEY) ?? "") ?? "1d";
}

export function writeStoredInterval(storage: { setItem(key: string, value: string): void }, interval: ChartInterval): void {
  storage.setItem(CHART_INTERVAL_STORAGE_KEY, interval);
}
