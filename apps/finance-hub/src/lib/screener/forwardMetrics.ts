import {
  fyPlus1Estimate,
  IMPLIED_FCF_FORMULA,
  IMPLIED_FCF_LABEL,
  impliedForwardFcf,
  labelForwardAnnualEstimates,
  trailingFcfMargin,
  type ForwardConsensusSnapshot,
} from "@/lib/companyOverview/forwardConsensusParse";
import { trailingFcfFromXbrl } from "@/lib/companyOverview/trailingFcf";
import type { ParsedXbrlFinancials } from "@/lib/companyOverview/secXbrlFinancials";
import type { Cited } from "@/lib/screener/types";
import { EMPTY_CITED } from "@/lib/screener/types";

export { trailingFcfFromXbrl };

export type ScreenerForwardMetrics = {
  fwdEpsFy1: Cited;
  fwdPe: Cited;
  fwdRevFy1: Cited;
  fwdRevGrowthPct: Cited;
  fwdEbitdaFy1: Cited;
  impliedFwdFcf: Cited;
  impliedFwdFcfYieldPct: Cited;
};

export function emptyForwardMetrics(): ScreenerForwardMetrics {
  const blank = (): Cited => ({ ...EMPTY_CITED, peers: [] });
  return {
    fwdEpsFy1: blank(),
    fwdPe: blank(),
    fwdRevFy1: blank(),
    fwdRevGrowthPct: blank(),
    fwdEbitdaFy1: blank(),
    impliedFwdFcf: blank(),
    impliedFwdFcfYieldPct: blank(),
  };
}

function citedNum(
  value: number | null,
  source: string | null,
  asOf: string | null,
  meta: Record<string, unknown> | null,
): Cited {
  if (value == null || !Number.isFinite(value) || !source) return { ...EMPTY_CITED, peers: [] };
  return {
    ...EMPTY_CITED,
    valueNum: value,
    source,
    asOf,
    fetchedAt: asOf,
    singleSource: true,
    meta,
    peers: [],
  };
}

function labeledSnapshot(
  snapshot: ForwardConsensusSnapshot | null,
  lastReportedEnd: string | null,
  lastReportedFy: number | null,
): ForwardConsensusSnapshot | null {
  if (!snapshot) return null;
  return {
    ...snapshot,
    fmpAnnual: labelForwardAnnualEstimates(snapshot.fmpAnnual, {
      lastReportedEnd,
      lastReportedFy,
      today: new Date().toISOString().slice(0, 10),
      limit: 6,
    }),
  };
}

export function buildScreenerForwardMetrics(opts: {
  snapshot: ForwardConsensusSnapshot | null;
  xbrl: ParsedXbrlFinancials | null;
  lastPrice: number | null;
  marketCap: number | null;
  revenueTtm: number | null;
}): ScreenerForwardMetrics {
  const trailing = trailingFcfFromXbrl(opts.xbrl);
  const snapshot = labeledSnapshot(opts.snapshot, trailing.lastReportedEnd, trailing.lastReportedFy);
  const fy1 = fyPlus1Estimate(snapshot);
  const source = fy1.source === "fmp" ? "fmp_consensus" : fy1.source === "yahoo_+1y" ? "yahoo_consensus" : null;
  const asOf = fy1.asOf ?? snapshot?.fetchedAt?.slice(0, 10) ?? null;
  const price = opts.lastPrice ?? snapshot?.lastPrice ?? null;
  const fwdPe = price != null && price > 0 && fy1.epsAvg != null && fy1.epsAvg !== 0 ? price / fy1.epsAvg : null;
  const revBase = opts.revenueTtm ?? trailing.revenue;
  const growth =
    fy1.revenueAvg != null && revBase != null && revBase > 0 ? ((fy1.revenueAvg - revBase) / revBase) * 100 : null;
  const margin = trailingFcfMargin(trailing.freeCashFlow, trailing.revenue);
  const implied = impliedForwardFcf(fy1.revenueAvg, margin);
  const cap = opts.marketCap ?? snapshot?.yahooMarketCap ?? null;
  const yieldPct = implied != null && cap != null && cap > 0 ? (implied / cap) * 100 : null;
  const modeledMeta = {
    modeled: true,
    label: IMPLIED_FCF_LABEL,
    formula: IMPLIED_FCF_FORMULA,
    trailingFcf: trailing.freeCashFlow,
    trailingRevenue: trailing.revenue,
    trailingFcfMargin: margin,
    consensusRevenueAvg: fy1.revenueAvg,
  };

  return {
    fwdEpsFy1: citedNum(fy1.epsAvg, source, asOf, { period: "FY+1E", estimate: true }),
    fwdPe: citedNum(fwdPe, source && fwdPe != null ? "consensus_computed" : null, asOf, {
      period: "FY+1E",
      estimate: true,
      formula: "lastPrice / FY+1E consensus EPS",
      lastPrice: price,
      fwdEps: fy1.epsAvg,
    }),
    fwdRevFy1: citedNum(fy1.revenueAvg, source, asOf, { period: "FY+1E", estimate: true }),
    fwdRevGrowthPct: citedNum(growth, source && growth != null ? "consensus_computed" : null, asOf, {
      period: "FY+1E",
      estimate: true,
      formula: "(FY+1E consensus revenue − trailing revenue) / trailing revenue",
      trailingRevenue: revBase,
    }),
    fwdEbitdaFy1: citedNum(fy1.ebitdaAvg, fy1.ebitdaAvg != null ? "fmp_consensus" : null, asOf, {
      period: "FY+1E",
      estimate: true,
    }),
    impliedFwdFcf: citedNum(implied, implied != null ? "implied_fcf_modeled" : null, asOf, modeledMeta),
    impliedFwdFcfYieldPct: citedNum(yieldPct, yieldPct != null ? "implied_fcf_modeled" : null, asOf, {
      ...modeledMeta,
      formula: `${IMPLIED_FCF_FORMULA}; yield = implied FCF / market cap`,
      marketCap: cap,
    }),
  };
}

export function compareForwardSort(a: number | null, b: number | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a - b;
}
