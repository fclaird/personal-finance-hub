import { earningsBeatMiss, type BeatMiss } from "@/lib/companyOverview/earningsBeat";
import type { FinancialPeriod } from "@/lib/companyOverview/secXbrlFinancials";
import type { FinnhubEarningsHistoryItem } from "@/lib/earnings/finnhub";

export type EpsPoint = {
  label: string;
  periodEnd: string | null;
  fy: number | null;
  fp: string | null;
  actual: number | null;
  estimate: number | null;
  surprisePct: number | null;
  result: BeatMiss | null;
  estimateLow?: number | null;
  estimateHigh?: number | null;
  numAnalysts?: number | null;
  forward?: boolean;
};

function finite(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

export function epsSurprisePct(actual: number | null, estimate: number | null): number | null {
  if (actual == null || estimate == null || estimate === 0) return null;
  return ((actual - estimate) / Math.abs(estimate)) * 100;
}

function daysBetween(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`);
  const tb = Date.parse(`${b}T00:00:00Z`);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return NaN;
  return Math.abs(ta - tb) / 86_400_000;
}

function matchFinnhub(
  period: FinancialPeriod,
  history: readonly FinnhubEarningsHistoryItem[],
): FinnhubEarningsHistoryItem | null {
  let best: { row: FinnhubEarningsHistoryItem; gap: number } | null = null;
  for (const row of history) {
    const periodEnd = typeof row.period === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.period) ? row.period.slice(0, 10) : null;
    if (periodEnd) {
      const gap = daysBetween(period.periodEnd, periodEnd);
      if (Number.isFinite(gap) && gap <= 20 && (!best || gap < best.gap)) best = { row, gap };
      continue;
    }
    const year = finite(row.year);
    const quarter = finite(row.quarter);
    if (year != null && period.fy != null && Math.trunc(year) === period.fy) {
      const fp = period.fp ?? "";
      if (quarter != null && fp === `Q${Math.trunc(quarter)}`) return row;
    }
  }
  return best?.row ?? null;
}

/** Quarterly actual EPS prefers SEC XBRL, then Finnhub. Estimates come only from Finnhub. */
export function buildQuarterlyEpsSeries(
  periods: readonly FinancialPeriod[],
  history: readonly FinnhubEarningsHistoryItem[],
): EpsPoint[] {
  return periods.map((period) => {
    const matched = matchFinnhub(period, history);
    const actual = period.dilutedEps ?? finite(matched?.actual);
    const estimate = finite(matched?.estimate);
    return {
      label: period.label,
      periodEnd: period.periodEnd,
      fy: period.fy,
      fp: period.fp,
      actual,
      estimate,
      surprisePct: finite(matched?.surprisePercent) ?? epsSurprisePct(actual, estimate),
      result: earningsBeatMiss(actual, estimate),
    };
  });
}

/** Annual actual diluted EPS from SEC. Consensus stays null unless a matching annual estimate exists. */
export function buildAnnualEpsSeries(
  periods: readonly FinancialPeriod[],
  history: readonly FinnhubEarningsHistoryItem[],
): EpsPoint[] {
  return periods.map((period) => {
    const annualMatch = history.find((row) => {
      const quarter = finite(row.quarter);
      const year = finite(row.year);
      return quarter == null && year != null && period.fy != null && Math.trunc(year) === period.fy;
    });
    const actual = period.dilutedEps ?? finite(annualMatch?.actual);
    const estimate = finite(annualMatch?.estimate);
    return {
      label: period.label,
      periodEnd: period.periodEnd,
      fy: period.fy,
      fp: period.fp,
      actual,
      estimate,
      surprisePct: epsSurprisePct(actual, estimate),
      result: earningsBeatMiss(actual, estimate),
    };
  });
}
