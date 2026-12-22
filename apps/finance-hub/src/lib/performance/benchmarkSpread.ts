/** Multi-benchmark overlay helpers: 60/40 blend, window rebase, and alpha spread. */

import { rebasePct } from "@/lib/performance/timeframeReturns";

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Buy-and-hold 60/40 from two cumulative percent series that share a baseline.
 * Null when either leg is missing.
 */
export function blend6040Pct(spyPct: number | null | undefined, aggPct: number | null | undefined): number | null {
  if (!isFiniteNumber(spyPct) || !isFiniteNumber(aggPct)) return null;
  return (0.6 * (1 + spyPct / 100) + 0.4 * (1 + aggPct / 100) - 1) * 100;
}

/** Portfolio minus benchmark, both in percent points for the same window. */
export function alphaSpreadPct(
  portfolioPct: number | null | undefined,
  benchmarkPct: number | null | undefined,
): number | null {
  if (!isFiniteNumber(portfolioPct) || !isFiniteNumber(benchmarkPct)) return null;
  return portfolioPct - benchmarkPct;
}

export function windowBenchmarkReturnPct(
  startPct: number | null | undefined,
  endPct: number | null | undefined,
): number | null {
  if (!isFiniteNumber(startPct) || !isFiniteNumber(endPct)) return null;
  return rebasePct(endPct, startPct);
}

export function attach6040Series(
  spy: readonly (number | null)[],
  agg: readonly (number | null)[],
): Array<number | null> {
  const n = Math.max(spy.length, agg.length);
  const out: Array<number | null> = [];
  for (let i = 0; i < n; i++) out.push(blend6040Pct(spy[i], agg[i]));
  return out;
}
