/** Pure parsers and modeled-FCF math for forward consensus. No I/O. */

export const FORWARD_CONSENSUS_PARSER_VERSION = 1;
export const IMPLIED_FCF_LABEL = "Implied FCF (modeled)";
export const IMPLIED_FCF_FORMULA = "Consensus Rev × Trailing SEC FCF Margin";

export type ConsensusBand = {
  low: number | null;
  avg: number | null;
  high: number | null;
};

export type FmpAnnualEstimate = {
  date: string;
  fiscalYear: number | null;
  label: string;
  revenueLow: number | null;
  revenueAvg: number | null;
  revenueHigh: number | null;
  ebitdaLow: number | null;
  ebitdaAvg: number | null;
  ebitdaHigh: number | null;
  ebitLow: number | null;
  ebitAvg: number | null;
  ebitHigh: number | null;
  netIncomeLow: number | null;
  netIncomeAvg: number | null;
  netIncomeHigh: number | null;
  epsLow: number | null;
  epsAvg: number | null;
  epsHigh: number | null;
  numAnalystsRevenue: number | null;
  numAnalystsEps: number | null;
};

export type YahooTrendPeriodId = "0q" | "+1q" | "0y" | "+1y";

export type YahooTrendPeriod = {
  period: YahooTrendPeriodId;
  endDate: string | null;
  eps: ConsensusBand & { numAnalysts: number | null };
  revenue: ConsensusBand & { numAnalysts: number | null };
};

export type ImpliedFcfPoint = {
  label: string;
  date: string | null;
  fiscalYear: number | null;
  consensusRevenueAvg: number | null;
  impliedFcf: number | null;
};

export type ForwardConsensusSnapshot = {
  symbol: string;
  fmpAnnual: FmpAnnualEstimate[];
  yahooTrend: YahooTrendPeriod[];
  lastPrice: number | null;
  yahooMarketCap: number | null;
  fetchedAt: string | null;
  sources: { fmp: boolean; yahoo: boolean };
};

const YAHOO_PERIODS: readonly YahooTrendPeriodId[] = ["0q", "+1q", "0y", "+1y"];

export function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function yahooRaw(value: unknown): number | null {
  if (value && typeof value === "object" && "raw" in value) return finiteNumber((value as { raw?: unknown }).raw);
  return finiteNumber(value);
}

function yahooFmtDate(value: unknown): string | null {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  if (value && typeof value === "object") {
    const fmt = (value as { fmt?: unknown }).fmt;
    if (typeof fmt === "string" && /^\d{4}-\d{2}-\d{2}/.test(fmt)) return fmt.slice(0, 10);
    const raw = yahooRaw(value);
    if (raw != null && raw > 0) {
      const ms = raw > 1e12 ? raw : raw * 1000;
      const d = new Date(ms);
      if (Number.isFinite(d.getTime())) return d.toISOString().slice(0, 10);
    }
  }
  return null;
}

function fiscalYearFromDate(date: string): number | null {
  const year = Number(date.slice(0, 4));
  return Number.isInteger(year) && year >= 1990 && year <= 2100 ? year : null;
}

function emptyBand(): ConsensusBand & { numAnalysts: number | null } {
  return { low: null, avg: null, high: null, numAnalysts: null };
}

function bandFromUnknown(value: unknown): ConsensusBand & { numAnalysts: number | null } {
  if (!value || typeof value !== "object") return emptyBand();
  const row = value as Record<string, unknown>;
  return {
    low: yahooRaw(row.low),
    avg: yahooRaw(row.avg),
    high: yahooRaw(row.high),
    numAnalysts: yahooRaw(row.numberOfAnalysts),
  };
}

function fmpRows(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object");
  }
  if (payload && typeof payload === "object") {
    const root = payload as Record<string, unknown>;
    if (Array.isArray(root.data)) return fmpRows(root.data);
    if (Array.isArray(root.estimates)) return fmpRows(root.estimates);
  }
  return [];
}

/** Parse FMP `/stable/analyst-estimates?period=annual` JSON. Drops rows without a date. */
export function parseFmpAnnualEstimates(payload: unknown): FmpAnnualEstimate[] {
  const out: FmpAnnualEstimate[] = [];
  for (const row of fmpRows(payload)) {
    const dateRaw = typeof row.date === "string" ? row.date.trim() : "";
    if (!/^\d{4}-\d{2}-\d{2}/.test(dateRaw)) continue;
    const date = dateRaw.slice(0, 10);
    out.push({
      date,
      fiscalYear: fiscalYearFromDate(date),
      label: "",
      revenueLow: finiteNumber(row.revenueLow),
      revenueAvg: finiteNumber(row.revenueAvg),
      revenueHigh: finiteNumber(row.revenueHigh),
      ebitdaLow: finiteNumber(row.ebitdaLow),
      ebitdaAvg: finiteNumber(row.ebitdaAvg),
      ebitdaHigh: finiteNumber(row.ebitdaHigh),
      ebitLow: finiteNumber(row.ebitLow),
      ebitAvg: finiteNumber(row.ebitAvg),
      ebitHigh: finiteNumber(row.ebitHigh),
      netIncomeLow: finiteNumber(row.netIncomeLow),
      netIncomeAvg: finiteNumber(row.netIncomeAvg),
      netIncomeHigh: finiteNumber(row.netIncomeHigh),
      epsLow: finiteNumber(row.epsLow),
      epsAvg: finiteNumber(row.epsAvg),
      epsHigh: finiteNumber(row.epsHigh),
      numAnalystsRevenue: finiteNumber(row.numAnalystsRevenue),
      numAnalystsEps: finiteNumber(row.numAnalystsEps),
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

/**
 * Keep fiscal years after the last reported annual period and label them FY+1E…
 * When no reported year is known, keep dates on or after `today`.
 */
export function labelForwardAnnualEstimates(
  estimates: readonly FmpAnnualEstimate[],
  opts: { lastReportedEnd?: string | null; lastReportedFy?: number | null; today: string; limit?: number },
): FmpAnnualEstimate[] {
  const lastEnd = opts.lastReportedEnd && /^\d{4}-\d{2}-\d{2}/.test(opts.lastReportedEnd) ? opts.lastReportedEnd.slice(0, 10) : null;
  const lastFy = opts.lastReportedFy != null && Number.isFinite(opts.lastReportedFy) ? Math.trunc(opts.lastReportedFy) : null;
  const today = opts.today.slice(0, 10);
  const forward = estimates.filter((row) => {
    if (lastEnd) return row.date > lastEnd;
    if (lastFy != null && row.fiscalYear != null) return row.fiscalYear > lastFy;
    return row.date >= today || (row.fiscalYear != null && row.fiscalYear >= Number(today.slice(0, 4)));
  });
  const limit = opts.limit ?? 6;
  return forward.slice(0, limit).map((row, index) => ({
    ...row,
    label: `FY+${index + 1}E`,
  }));
}

/** Parse Yahoo quoteSummary `earningsTrend` for 0q, +1q, 0y, +1y. Missing periods stay absent. */
export function parseYahooEarningsTrend(payload: unknown): YahooTrendPeriod[] {
  const root = payload as { quoteSummary?: { result?: Array<{ earningsTrend?: { trend?: unknown } }> } } | null;
  const trend = root?.quoteSummary?.result?.[0]?.earningsTrend?.trend;
  if (!Array.isArray(trend)) return [];
  const byPeriod = new Map<YahooTrendPeriodId, YahooTrendPeriod>();
  for (const item of trend) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const period = typeof row.period === "string" ? row.period : "";
    if (!YAHOO_PERIODS.includes(period as YahooTrendPeriodId)) continue;
    byPeriod.set(period as YahooTrendPeriodId, {
      period: period as YahooTrendPeriodId,
      endDate: yahooFmtDate(row.endDate),
      eps: bandFromUnknown(row.earningsEstimate),
      revenue: bandFromUnknown(row.revenueEstimate),
    });
  }
  return YAHOO_PERIODS.map((period) => byPeriod.get(period)).filter((row): row is YahooTrendPeriod => row != null);
}

export function parseYahooPriceSlice(payload: unknown): { lastPrice: number | null; marketCap: number | null } {
  const root = payload as { quoteSummary?: { result?: Array<{ price?: Record<string, unknown> }> } } | null;
  const price = root?.quoteSummary?.result?.[0]?.price;
  if (!price) return { lastPrice: null, marketCap: null };
  const last = yahooRaw(price.regularMarketPrice);
  const cap = yahooRaw(price.marketCap);
  return {
    lastPrice: last != null && last > 0 ? last : null,
    marketCap: cap != null && cap > 0 ? cap : null,
  };
}

export function yahooPeriod(trend: readonly YahooTrendPeriod[], period: YahooTrendPeriodId): YahooTrendPeriod | null {
  return trend.find((row) => row.period === period) ?? null;
}

/** Trailing FCF / Revenue. Null unless both figures exist and revenue > 0. Negative FCF is kept. */
export function trailingFcfMargin(freeCashFlow: number | null | undefined, revenue: number | null | undefined): number | null {
  if (freeCashFlow == null || revenue == null) return null;
  if (!Number.isFinite(freeCashFlow) || !Number.isFinite(revenue) || !(revenue > 0)) return null;
  return freeCashFlow / revenue;
}

/** impliedFcf = consensusRevenueAvg * trailingFcfMargin. Never a Street FCF consensus. */
export function impliedForwardFcf(
  consensusRevenueAvg: number | null | undefined,
  margin: number | null | undefined,
): number | null {
  if (consensusRevenueAvg == null || margin == null) return null;
  if (!Number.isFinite(consensusRevenueAvg) || !Number.isFinite(margin)) return null;
  return consensusRevenueAvg * margin;
}

export function impliedFcfSeries(
  annual: readonly FmpAnnualEstimate[],
  margin: number | null,
  yahooTrend: readonly YahooTrendPeriod[] = [],
): ImpliedFcfPoint[] {
  if (annual.length > 0) {
    return annual.map((row) => ({
      label: row.label || row.date,
      date: row.date,
      fiscalYear: row.fiscalYear,
      consensusRevenueAvg: row.revenueAvg,
      impliedFcf: impliedForwardFcf(row.revenueAvg, margin),
    }));
  }
  const yahoo = yahooPeriod(yahooTrend, "+1y");
  if (!yahoo || yahoo.revenue.avg == null) return [];
  return [
    {
      label: "FY+1E",
      date: yahoo.endDate,
      fiscalYear: yahoo.endDate ? Number(yahoo.endDate.slice(0, 4)) || null : null,
      consensusRevenueAvg: yahoo.revenue.avg,
      impliedFcf: impliedForwardFcf(yahoo.revenue.avg, margin),
    },
  ];
}

export function consensusNetMarginPct(netIncomeAvg: number | null, revenueAvg: number | null): number | null {
  if (netIncomeAvg == null || revenueAvg == null) return null;
  if (!Number.isFinite(netIncomeAvg) || !Number.isFinite(revenueAvg) || revenueAvg === 0) return null;
  return (netIncomeAvg / revenueAvg) * 100;
}

export function emptyForwardConsensus(symbol: string): ForwardConsensusSnapshot {
  return {
    symbol,
    fmpAnnual: [],
    yahooTrend: [],
    lastPrice: null,
    yahooMarketCap: null,
    fetchedAt: null,
    sources: { fmp: false, yahoo: false },
  };
}

export function mergeForwardConsensus(opts: {
  symbol: string;
  fmpAnnual: FmpAnnualEstimate[];
  yahooTrend: YahooTrendPeriod[];
  lastPrice: number | null;
  yahooMarketCap: number | null;
  fetchedAt: string | null;
}): ForwardConsensusSnapshot {
  return {
    symbol: opts.symbol,
    fmpAnnual: opts.fmpAnnual,
    yahooTrend: opts.yahooTrend,
    lastPrice: opts.lastPrice,
    yahooMarketCap: opts.yahooMarketCap,
    fetchedAt: opts.fetchedAt,
    sources: {
      fmp: opts.fmpAnnual.length > 0,
      yahoo: opts.yahooTrend.length > 0,
    },
  };
}

export function snapshotHasConsensus(snapshot: ForwardConsensusSnapshot | null | undefined): boolean {
  if (!snapshot) return false;
  return snapshot.fmpAnnual.length > 0 || snapshot.yahooTrend.length > 0;
}

/** Upcoming print: Yahoo 0q first, then FMP FY+1E averages when quarterly consensus is missing. */
export function upcomingConsensusEstimates(snapshot: ForwardConsensusSnapshot | null | undefined): {
  epsEstimate: number | null;
  revenueEstimate: number | null;
  source: "yahoo_0q" | "fmp_annual" | null;
} {
  const q0 = snapshot ? yahooPeriod(snapshot.yahooTrend, "0q") : null;
  const epsQ = q0?.eps.avg ?? null;
  const revQ = q0?.revenue.avg ?? null;
  if (epsQ != null || revQ != null) {
    return { epsEstimate: epsQ, revenueEstimate: revQ, source: "yahoo_0q" };
  }
  const fy1 = snapshot?.fmpAnnual[0] ?? null;
  if (fy1 && (fy1.epsAvg != null || fy1.revenueAvg != null)) {
    return { epsEstimate: fy1.epsAvg, revenueEstimate: fy1.revenueAvg, source: "fmp_annual" };
  }
  return { epsEstimate: null, revenueEstimate: null, source: null };
}

export function fyPlus1Estimate(snapshot: ForwardConsensusSnapshot | null | undefined): {
  epsAvg: number | null;
  revenueAvg: number | null;
  ebitdaAvg: number | null;
  netIncomeAvg: number | null;
  source: "fmp" | "yahoo_+1y" | null;
  asOf: string | null;
} {
  const fmp = snapshot?.fmpAnnual[0] ?? null;
  if (fmp && (fmp.epsAvg != null || fmp.revenueAvg != null || fmp.ebitdaAvg != null)) {
    return {
      epsAvg: fmp.epsAvg,
      revenueAvg: fmp.revenueAvg,
      ebitdaAvg: fmp.ebitdaAvg,
      netIncomeAvg: fmp.netIncomeAvg,
      source: "fmp",
      asOf: fmp.date,
    };
  }
  const yahoo = snapshot ? yahooPeriod(snapshot.yahooTrend, "+1y") : null;
  if (yahoo && (yahoo.eps.avg != null || yahoo.revenue.avg != null)) {
    return {
      epsAvg: yahoo.eps.avg,
      revenueAvg: yahoo.revenue.avg,
      ebitdaAvg: null,
      netIncomeAvg: null,
      source: "yahoo_+1y",
      asOf: yahoo.endDate,
    };
  }
  return { epsAvg: null, revenueAvg: null, ebitdaAvg: null, netIncomeAvg: null, source: null, asOf: null };
}
