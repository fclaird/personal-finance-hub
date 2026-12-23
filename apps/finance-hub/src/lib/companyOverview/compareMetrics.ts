/** Side-by-side compare metrics. Missing inputs stay null; ranks skip blanks. */

import { formatMaybeNumber, formatMaybePct, formatMaybeUsdCompact, formatRangeReturn } from "@/lib/companyOverview/format";
import type { CompanyFinancialsPayload } from "@/lib/companyOverview/loadCompanyFinancials";
import type { CompanyStats } from "@/lib/companyOverview/mergeFundamentals";
import { rangeReturnPct, type PriceBar, type RangeKey } from "@/lib/companyOverview/rangeReturns";
import type { CompanyOverviewPayload } from "@/lib/companyOverview/types";
import { fyPlus1Estimate, IMPLIED_FCF_LABEL } from "@/lib/companyOverview/forwardConsensusParse";
import { formatDisplayDate } from "@/lib/formatDate";

export type RankDirection = "higher" | "lower" | "none";

export type CompareMetricId =
  | "last"
  | "dayPct"
  | "marketCap"
  | "enterpriseValue"
  | "week52"
  | "fromHigh"
  | "ret1M"
  | "ret3M"
  | "ret6M"
  | "retYTD"
  | "ret1Y"
  | "ret5Y"
  | "peTtm"
  | "peForward"
  | "evEbitda"
  | "ps"
  | "pFcf"
  | "fcfYield"
  | "fwdEps"
  | "fwdRevenue"
  | "impliedFcf"
  | "nextEarnings"
  | "revenueGrowth"
  | "grossMargin"
  | "operatingMargin"
  | "netMargin"
  | "fcfMargin"
  | "roe"
  | "cash"
  | "totalDebt"
  | "netCash";

export type CompareMetricDef = {
  id: CompareMetricId;
  group: string;
  label: string;
  rank: RankDirection;
};

export const COMPARE_METRIC_DEFS: CompareMetricDef[] = [
  { id: "last", group: "Price & Size", label: "Last Price", rank: "none" },
  { id: "dayPct", group: "Price & Size", label: "Day %", rank: "higher" },
  { id: "marketCap", group: "Price & Size", label: "Market Cap", rank: "none" },
  { id: "enterpriseValue", group: "Price & Size", label: "Enterprise Value", rank: "none" },
  { id: "week52", group: "Price & Size", label: "52W Range", rank: "none" },
  { id: "fromHigh", group: "Price & Size", label: "% from 52W High", rank: "higher" },
  { id: "ret1M", group: "Period Returns", label: "1M", rank: "higher" },
  { id: "ret3M", group: "Period Returns", label: "3M", rank: "higher" },
  { id: "ret6M", group: "Period Returns", label: "6M", rank: "higher" },
  { id: "retYTD", group: "Period Returns", label: "YTD", rank: "higher" },
  { id: "ret1Y", group: "Period Returns", label: "1Y", rank: "higher" },
  { id: "ret5Y", group: "Period Returns", label: "5Y", rank: "higher" },
  { id: "peTtm", group: "Valuation", label: "P/E (TTM)", rank: "lower" },
  { id: "peForward", group: "Valuation", label: "Forward P/E", rank: "lower" },
  { id: "evEbitda", group: "Valuation", label: "EV/EBITDA", rank: "lower" },
  { id: "ps", group: "Valuation", label: "P/S", rank: "lower" },
  { id: "pFcf", group: "Valuation", label: "P/FCF", rank: "lower" },
  { id: "fcfYield", group: "Valuation", label: "FCF Yield", rank: "higher" },
  { id: "fwdEps", group: "Forward Consensus", label: "Fwd EPS", rank: "none" },
  { id: "fwdRevenue", group: "Forward Consensus", label: "Fwd Revenue", rank: "none" },
  { id: "impliedFcf", group: "Forward Consensus", label: IMPLIED_FCF_LABEL, rank: "none" },
  { id: "nextEarnings", group: "Forward Consensus", label: "Next Earnings", rank: "none" },
  { id: "revenueGrowth", group: "Growth & Profitability", label: "Revenue Growth YoY", rank: "higher" },
  { id: "grossMargin", group: "Growth & Profitability", label: "Gross Margin", rank: "higher" },
  { id: "operatingMargin", group: "Growth & Profitability", label: "Operating Margin", rank: "higher" },
  { id: "netMargin", group: "Growth & Profitability", label: "Net Margin", rank: "higher" },
  { id: "fcfMargin", group: "Growth & Profitability", label: "FCF Margin", rank: "higher" },
  { id: "roe", group: "Growth & Profitability", label: "ROE", rank: "higher" },
  { id: "cash", group: "Balance Sheet", label: "Cash & Equivalents", rank: "higher" },
  { id: "totalDebt", group: "Balance Sheet", label: "Total Debt", rank: "lower" },
  { id: "netCash", group: "Balance Sheet", label: "Net Cash / Debt", rank: "higher" },
];

export type CompareQuoteLite = {
  last: number | null;
  changePercent: number | null;
  week52High: number | null;
  week52Low: number | null;
};

export type CompareColumnInput = {
  symbol: string;
  overview: CompanyOverviewPayload | null;
  financials: CompanyFinancialsPayload | null;
  quote: CompareQuoteLite | null;
  bars: readonly PriceBar[];
};

export type CompareCell = {
  value: number | null;
  display: string;
  badge: string | null;
  best: boolean;
};

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function ratio(numer: number | null, denom: number | null): number | null {
  if (numer == null || denom == null || denom === 0) return null;
  const out = numer / denom;
  return Number.isFinite(out) ? out : null;
}

function latestPeriod(financials: CompanyFinancialsPayload | null) {
  const annual = financials?.annual ?? [];
  if (annual.length > 0) return annual[annual.length - 1]!;
  const quarterly = financials?.quarterly ?? [];
  return quarterly.length > 0 ? quarterly[quarterly.length - 1]! : null;
}

function priorAnnual(financials: CompanyFinancialsPayload | null) {
  const annual = financials?.annual ?? [];
  return annual.length >= 2 ? annual[annual.length - 2]! : null;
}

function statsOf(overview: CompanyOverviewPayload | null): CompanyStats | null {
  return overview?.stats ?? null;
}

export function pctFrom52wHigh(last: number | null, high: number | null): number | null {
  if (last == null || high == null || !(high > 0) || !(last > 0)) return null;
  return ((last / high) - 1) * 100;
}

export function buildCompareValues(input: CompareColumnInput): Record<CompareMetricId, { value: number | null; display: string; badge: string | null }> {
  const stats = statsOf(input.overview);
  const last = finite(input.quote?.last) ?? (input.bars.length > 0 ? input.bars[input.bars.length - 1]!.close : null);
  const dayPct =
    input.quote?.changePercent != null && Number.isFinite(input.quote.changePercent)
      ? input.quote.changePercent * 100
      : null;
  const high = finite(input.quote?.week52High) ?? finite(stats?.week52High);
  const low = finite(input.quote?.week52Low) ?? finite(stats?.week52Low);
  const period = latestPeriod(input.financials);
  const prior = priorAnnual(input.financials);
  const revenue = finite(period?.revenue) ?? finite(stats?.revenueTtm);
  const fcf = finite(period?.freeCashFlow) ?? finite(stats?.freeCashFlow);
  const cash = finite(period?.cash) ?? finite(stats?.totalCash);
  const debt = finite(period?.totalDebt) ?? finite(stats?.totalDebt);
  const ebitda = finite(stats?.ebitda);
  const ev = finite(stats?.enterpriseValue);
  const mkt = finite(stats?.marketCap);
  const fy1 = fyPlus1Estimate(input.financials?.forward ?? null);
  const implied = (input.financials?.impliedFcf ?? []).find((row) => row.impliedFcf != null) ?? null;
  const growth =
    revenue != null && prior?.revenue != null && prior.revenue !== 0
      ? (revenue / prior.revenue - 1)
      : finite(stats?.revenueGrowth);
  const gross = ratio(finite(period?.grossProfit), revenue) ?? finite(stats?.grossMargin);
  const operating = ratio(finite(period?.operatingIncome), revenue) ?? finite(stats?.operatingMargin);
  const netMargin = finite(stats?.netMargin) ?? ratio(finite(period?.netIncome), revenue);
  const fcfMargin = ratio(fcf, revenue);
  const pFcf = fcf != null && fcf > 0 ? ratio(mkt, fcf) : null;
  const fcfYield = mkt != null && mkt > 0 && fcf != null ? fcf / mkt : null;
  const evEbitda = ebitda != null && ebitda > 0 ? ratio(ev, ebitda) : null;
  const netCash = cash != null && debt != null ? cash - debt : null;
  const fromHigh = pctFrom52wHigh(last, high);

  const ret = (range: RangeKey) => rangeReturnPct(input.bars, range);

  const week52 =
    high != null || low != null ? `${formatMaybeNumber(low, 2)} – ${formatMaybeNumber(high, 2)}` : "—";

  return {
    last: { value: last, display: formatMaybeNumber(last, 2), badge: null },
    dayPct: { value: dayPct, display: formatMaybePct(dayPct, 2, true), badge: null },
    marketCap: { value: mkt, display: formatMaybeUsdCompact(mkt), badge: null },
    enterpriseValue: { value: ev, display: formatMaybeUsdCompact(ev), badge: null },
    week52: { value: high, display: week52, badge: null },
    fromHigh: { value: fromHigh, display: formatRangeReturn(fromHigh), badge: null },
    ret1M: { value: ret("1M"), display: formatRangeReturn(ret("1M")), badge: null },
    ret3M: { value: ret("3M"), display: formatRangeReturn(ret("3M")), badge: null },
    ret6M: { value: ret("6M"), display: formatRangeReturn(ret("6M")), badge: null },
    retYTD: { value: ret("YTD"), display: formatRangeReturn(ret("YTD")), badge: null },
    ret1Y: { value: ret("1Y"), display: formatRangeReturn(ret("1Y")), badge: null },
    ret5Y: { value: ret("5Y"), display: formatRangeReturn(ret("5Y")), badge: null },
    peTtm: { value: finite(stats?.peTtm), display: formatMaybeNumber(stats?.peTtm, 1), badge: null },
    peForward: { value: finite(stats?.peForward), display: formatMaybeNumber(stats?.peForward, 1), badge: null },
    evEbitda: { value: evEbitda, display: formatMaybeNumber(evEbitda, 1), badge: null },
    ps: { value: finite(stats?.ps), display: formatMaybeNumber(stats?.ps, 2), badge: null },
    pFcf: { value: pFcf, display: formatMaybeNumber(pFcf, 1), badge: null },
    fcfYield: { value: fcfYield, display: formatMaybePct(fcfYield, 1), badge: null },
    fwdEps: {
      value: fy1.epsAvg ?? finite(input.overview?.earnings.epsEstimate),
      display: formatMaybeNumber(fy1.epsAvg ?? input.overview?.earnings.epsEstimate, 2),
      badge: fy1.source ?? input.overview?.earnings.epsEstimateSource ?? null,
    },
    fwdRevenue: {
      value: fy1.revenueAvg ?? finite(input.overview?.earnings.revenueEstimate),
      display: formatMaybeUsdCompact(fy1.revenueAvg ?? input.overview?.earnings.revenueEstimate),
      badge: fy1.source ?? input.overview?.earnings.revenueEstimateSource ?? null,
    },
    impliedFcf: {
      value: finite(implied?.impliedFcf),
      display: formatMaybeUsdCompact(implied?.impliedFcf),
      badge: implied?.impliedFcf != null ? "modeled" : null,
    },
    nextEarnings: {
      value: null,
      display: input.overview?.earnings.nextDate ? formatDisplayDate(input.overview.earnings.nextDate) : "—",
      badge: null,
    },
    revenueGrowth: { value: growth, display: formatMaybePct(growth, 1), badge: null },
    grossMargin: { value: gross, display: formatMaybePct(gross, 1), badge: null },
    operatingMargin: { value: operating, display: formatMaybePct(operating, 1), badge: null },
    netMargin: { value: netMargin, display: formatMaybePct(netMargin, 1), badge: null },
    fcfMargin: { value: fcfMargin, display: formatMaybePct(fcfMargin, 1), badge: null },
    roe: { value: finite(stats?.roe), display: formatMaybePct(stats?.roe, 1), badge: null },
    cash: { value: cash, display: formatMaybeUsdCompact(cash), badge: null },
    totalDebt: { value: debt, display: formatMaybeUsdCompact(debt), badge: null },
    netCash: { value: netCash, display: formatMaybeUsdCompact(netCash), badge: null },
  };
}

/** Best finite values in a row. Ties all highlight. Direction `none` never highlights. */
export function bestInGroupIndexes(values: readonly (number | null)[], direction: RankDirection): number[] {
  if (direction === "none") return [];
  const finiteIdx = values
    .map((value, index) => ({ value, index }))
    .filter((row): row is { value: number; index: number } => row.value != null && Number.isFinite(row.value));
  if (finiteIdx.length < 2) return [];
  const target =
    direction === "higher"
      ? Math.max(...finiteIdx.map((row) => row.value))
      : Math.min(...finiteIdx.map((row) => row.value));
  return finiteIdx.filter((row) => row.value === target).map((row) => row.index);
}

export function buildCompareGrid(columns: readonly CompareColumnInput[]): Array<{
  def: CompareMetricDef;
  cells: CompareCell[];
}> {
  const built = columns.map((column) => buildCompareValues(column));
  return COMPARE_METRIC_DEFS.map((def) => {
    const values = built.map((row) => row[def.id].value);
    const winners = new Set(bestInGroupIndexes(values, def.rank));
    return {
      def,
      cells: built.map((row, index) => ({
        ...row[def.id],
        best: winners.has(index),
      })),
    };
  });
}
