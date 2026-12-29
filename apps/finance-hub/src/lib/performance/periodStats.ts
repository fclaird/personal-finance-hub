/**
 * Period summary stats derived from an existing Performance window.
 * TWR and MWR use external cash flows when that history is present.
 */

import {
  computeMoneyWeightedReturnPct,
  computeTimeWeightedReturnPct,
  type ExternalCashFlow,
} from "@/lib/performance/cashFlowReturns";
import type { PerformanceSeriesPoint } from "@/lib/performance/timeframeReturns";

export type PeriodSummaryStats = {
  twrPct: number | null;
  mwrPct: number | null;
  dollarGain: number | null;
  periodReturnPct: number | null;
  maxDrawdownPct: number | null;
  volatilityPct: number | null;
  sharpe: number | null;
  sortino: number | null;
  beta: number | null;
  bestDayPct: number | null;
  worstDayPct: number | null;
  winRatePct: number | null;
};

const EMPTY: PeriodSummaryStats = {
  twrPct: null,
  mwrPct: null,
  dollarGain: null,
  periodReturnPct: null,
  maxDrawdownPct: null,
  volatilityPct: null,
  sharpe: null,
  sortino: null,
  beta: null,
  bestDayPct: null,
  worstDayPct: null,
  winRatePct: null,
};

function mean(xs: number[]): number | null {
  if (xs.length === 0) return null;
  return xs.reduce((sum, x) => sum + x, 0) / xs.length;
}

function stdev(xs: number[]): number | null {
  if (xs.length < 2) return null;
  const m = mean(xs);
  if (m == null) return null;
  const v = xs.reduce((sum, x) => sum + (x - m) * (x - m), 0) / (xs.length - 1);
  return Math.sqrt(v);
}

function wealthIndex(point: PerformanceSeriesPoint, start: PerformanceSeriesPoint): number | null {
  if (start.rawValue != null && point.rawValue != null && start.rawValue > 0 && Number.isFinite(point.rawValue)) {
    return point.rawValue / start.rawValue;
  }
  const startIndex = 1 + start.portfolioPct / 100;
  if (!(startIndex > 0) || !Number.isFinite(point.portfolioPct)) return null;
  return (1 + point.portfolioPct / 100) / startIndex;
}

function dailyReturns(slice: readonly PerformanceSeriesPoint[]): number[] {
  if (slice.length < 2) return [];
  const start = slice[0]!;
  const out: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    const prev = wealthIndex(slice[i - 1]!, start);
    const cur = wealthIndex(slice[i]!, start);
    if (prev == null || cur == null || !(prev > 0)) continue;
    out.push(cur / prev - 1);
  }
  return out;
}

function alignedDailyPairs(
  slice: readonly PerformanceSeriesPoint[],
  benchmarkId: string,
): Array<{ port: number; bench: number }> {
  if (slice.length < 2) return [];
  const start = slice[0]!;
  const startBench = start.benchmarks[benchmarkId];
  if (startBench == null || !Number.isFinite(startBench)) return [];
  const pairs: Array<{ port: number; bench: number }> = [];
  for (let i = 1; i < slice.length; i++) {
    const prev = slice[i - 1]!;
    const cur = slice[i]!;
    const prevW = wealthIndex(prev, start);
    const curW = wealthIndex(cur, start);
    const prevB = prev.benchmarks[benchmarkId];
    const curB = cur.benchmarks[benchmarkId];
    if (prevW == null || curW == null || !(prevW > 0)) continue;
    if (prevB == null || curB == null || !Number.isFinite(prevB) || !Number.isFinite(curB)) continue;
    const prevBenchIndex = 1 + prevB / 100;
    const curBenchIndex = 1 + curB / 100;
    if (!(prevBenchIndex > 0)) continue;
    pairs.push({ port: curW / prevW - 1, bench: curBenchIndex / prevBenchIndex - 1 });
  }
  return pairs;
}

function betaVsBenchmark(slice: readonly PerformanceSeriesPoint[], benchmarkId: string | null): number | null {
  if (!benchmarkId) return null;
  const pairs = alignedDailyPairs(slice, benchmarkId);
  if (pairs.length < 3) return null;
  const port = pairs.map((p) => p.port);
  const bench = pairs.map((p) => p.bench);
  const mp = mean(port);
  const mb = mean(bench);
  if (mp == null || mb == null) return null;
  let cov = 0;
  let varB = 0;
  for (let i = 0; i < pairs.length; i++) {
    const dp = port[i]! - mp;
    const db = bench[i]! - mb;
    cov += dp * db;
    varB += db * db;
  }
  if (!(varB > 1e-18)) return null;
  return cov / varB;
}

function maxDrawdownPct(slice: readonly PerformanceSeriesPoint[]): number | null {
  if (slice.length < 2) return null;
  const start = slice[0]!;
  let peak = wealthIndex(start, start);
  if (peak == null || !(peak > 0)) return null;
  let maxDd = 0;
  for (const point of slice) {
    const wealth = wealthIndex(point, start);
    if (wealth == null || !(wealth > 0)) continue;
    if (wealth > peak) peak = wealth;
    const dd = wealth / peak - 1;
    if (dd < maxDd) maxDd = dd;
  }
  return maxDd * 100;
}

export function computePeriodSummaryStats(
  slice: readonly PerformanceSeriesPoint[],
  primaryBenchmarkId: string | null,
  cashFlows: readonly ExternalCashFlow[] = [],
  cashFlowHistoryPresent = false,
): PeriodSummaryStats {
  if (slice.length < 2) return { ...EMPTY };

  const start = slice[0]!;
  const end = slice[slice.length - 1]!;
  const values = slice
    .filter((p) => p.rawValue != null && Number.isFinite(p.rawValue))
    .map((p) => ({ date: p.date, value: p.rawValue! }));
  const windowFlows = cashFlows.filter((f) => f.date > start.date && f.date <= end.date);
  const twrPct = cashFlowHistoryPresent ? computeTimeWeightedReturnPct(values, windowFlows) : null;
  const mwrPct = cashFlowHistoryPresent ? computeMoneyWeightedReturnPct(values, windowFlows) : null;
  const periodReturnPct =
    twrPct != null
      ? twrPct
      : start.rawValue != null && end.rawValue != null && start.rawValue > 0
        ? ((end.rawValue / start.rawValue) - 1) * 100
        : Number.isFinite(start.portfolioPct) && Number.isFinite(end.portfolioPct)
          ? ((1 + end.portfolioPct / 100) / (1 + start.portfolioPct / 100) - 1) * 100
          : null;
  const netFlows = windowFlows.reduce((sum, f) => sum + f.amount, 0);
  const dollarGain =
    start.rawValue != null && end.rawValue != null && Number.isFinite(start.rawValue) && Number.isFinite(end.rawValue)
      ? end.rawValue - start.rawValue - (cashFlowHistoryPresent ? netFlows : 0)
      : null;

  const daily = dailyReturns(slice);
  const avg = mean(daily);
  const sd = stdev(daily);
  const volatilityPct = sd != null ? sd * Math.sqrt(252) * 100 : null;
  const sharpe = avg != null && sd != null && sd > 1e-12 ? (avg / sd) * Math.sqrt(252) : null;
  const downside = daily.filter((r) => r < 0);
  const downSd = downside.length >= 2 ? stdev(downside) : downside.length === 1 ? Math.abs(downside[0]!) : null;
  const sortino = avg != null && downSd != null && downSd > 1e-12 ? (avg / downSd) * Math.sqrt(252) : null;
  const bestDayPct = daily.length > 0 ? Math.max(...daily) * 100 : null;
  const worstDayPct = daily.length > 0 ? Math.min(...daily) * 100 : null;
  const winRatePct = daily.length > 0 ? (daily.filter((r) => r > 0).length / daily.length) * 100 : null;

  return {
    twrPct,
    mwrPct,
    dollarGain,
    periodReturnPct,
    maxDrawdownPct: maxDrawdownPct(slice),
    volatilityPct,
    sharpe,
    sortino,
    beta: betaVsBenchmark(slice, primaryBenchmarkId),
    bestDayPct,
    worstDayPct,
    winRatePct,
  };
}

/** Underwater path in percent points from the running peak. */
export function drawdownSeries(slice: readonly PerformanceSeriesPoint[]): Array<{ date: string; drawdownPct: number }> {
  if (slice.length === 0) return [];
  const start = slice[0]!;
  let peak = wealthIndex(start, start);
  const out: Array<{ date: string; drawdownPct: number }> = [];
  for (const point of slice) {
    const wealth = wealthIndex(point, start);
    if (wealth == null || peak == null || !(peak > 0) || !(wealth > 0)) continue;
    if (wealth > peak) peak = wealth;
    out.push({ date: point.date, drawdownPct: (wealth / peak - 1) * 100 });
  }
  return out;
}
