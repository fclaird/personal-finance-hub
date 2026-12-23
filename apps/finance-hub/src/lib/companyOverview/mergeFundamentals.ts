import type { YahooCompanyOverview } from "@/lib/companyOverview/yahooParse";

export type CompanyStats = {
  marketCap: number | null;
  enterpriseValue: number | null;
  peTtm: number | null;
  peForward: number | null;
  ps: number | null;
  pb: number | null;
  epsTtm: number | null;
  revenueTtm: number | null;
  netMargin: number | null;
  roe: number | null;
  debtEquity: number | null;
  freeCashFlow: number | null;
  week52High: number | null;
  week52Low: number | null;
  avgVol: number | null;
  sharesOutstanding: number | null;
  beta: number | null;
  divYield: number | null;
  netIncomeTtm: number | null;
  ebitda: number | null;
  totalCash: number | null;
  totalDebt: number | null;
  revenueGrowth: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
};

export type SchwabOverviewSlice = {
  companyName: string | null;
  sector: string | null;
  industry: string | null;
  marketCap: number | null;
  pe: number | null;
  divYield: number | null;
  beta: number | null;
  week52High: number | null;
  week52Low: number | null;
  avgVol: number | null;
  sharesOutstanding: number | null;
  epsTtm: number | null;
  revenueTtm: number | null;
};

export type SecOverviewSlice = {
  revenueTtm: number | null;
  epsTtm: number | null;
  netIncomeTtm: number | null;
  freeCashFlow: number | null;
  employees: number | null;
  employeesYearAgo: number | null;
  cik: number | null;
};

export function pickNumber(...vals: Array<number | null | undefined>): number | null {
  for (const v of vals) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

export function pickPositive(...vals: Array<number | null | undefined>): number | null {
  for (const v of vals) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) return v;
  }
  return null;
}

export function pickString(...vals: Array<string | null | undefined>): string | null {
  for (const v of vals) {
    const s = (v ?? "").trim();
    if (s) return s;
  }
  return null;
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

export function schwabSliceFromProfile(profile: {
  companyName: string | null;
  sector: string | null;
  industry: string | null;
  marketCap: number | null;
  pe: number | null;
  divYield: number | null;
  beta: number | null;
  week52High: number | null;
  week52Low: number | null;
  avgVol: number | null;
  raw?: Record<string, unknown>;
}): SchwabOverviewSlice {
  const raw = profile.raw ?? {};
  return {
    companyName: profile.companyName,
    sector: profile.sector,
    industry: profile.industry,
    marketCap: profile.marketCap,
    pe: profile.pe,
    divYield: profile.divYield,
    beta: profile.beta,
    week52High: profile.week52High,
    week52Low: profile.week52Low,
    avgVol: profile.avgVol,
    sharesOutstanding: pickPositive(asNumber(raw.sharesOutstanding), asNumber(raw.shareOutstanding)),
    epsTtm: asNumber(raw.epsTTM) ?? asNumber(raw.eps),
    revenueTtm: asNumber(raw.revenueTTM) ?? asNumber(raw.totalRevenue),
  };
}

/**
 * Prefer SEC trailing figures, then Schwab, then Yahoo. Never fills a hole with a guess.
 * Schwab `pe` is unlabeled trailing/forward, so it is used for P/E (TTM) only when Yahoo has none.
 */
export function mergeCompanyStats(
  schwab: SchwabOverviewSlice | null,
  yahoo: YahooCompanyOverview | null,
  sec: SecOverviewSlice | null,
): CompanyStats {
  const revenueTtm = pickNumber(sec?.revenueTtm, schwab?.revenueTtm, yahoo?.revenueTtm);
  const netIncomeTtm = pickNumber(sec?.netIncomeTtm, yahoo?.netIncomeTtm);
  const netMargin =
    yahoo?.netMargin ??
    (revenueTtm != null && revenueTtm !== 0 && netIncomeTtm != null ? netIncomeTtm / revenueTtm : null);

  return {
    marketCap: pickPositive(schwab?.marketCap, yahoo?.marketCap),
    enterpriseValue: pickNumber(yahoo?.enterpriseValue),
    peTtm: pickNumber(yahoo?.peTtm, schwab?.pe),
    peForward: pickNumber(yahoo?.peForward),
    ps: pickNumber(yahoo?.ps),
    pb: pickNumber(yahoo?.pb),
    epsTtm: pickNumber(sec?.epsTtm, schwab?.epsTtm, yahoo?.epsTtm),
    revenueTtm,
    netMargin,
    roe: pickNumber(yahoo?.roe),
    debtEquity: pickNumber(yahoo?.debtEquity),
    freeCashFlow: pickNumber(sec?.freeCashFlow, yahoo?.freeCashFlow),
    week52High: pickPositive(schwab?.week52High, yahoo?.week52High),
    week52Low: pickPositive(schwab?.week52Low, yahoo?.week52Low),
    avgVol: pickPositive(schwab?.avgVol, yahoo?.avgVol),
    sharesOutstanding: pickPositive(schwab?.sharesOutstanding, yahoo?.sharesOutstanding),
    beta: pickNumber(schwab?.beta, yahoo?.beta),
    divYield: pickNumber(schwab?.divYield, yahoo?.divYield),
    netIncomeTtm,
    ebitda: pickNumber(yahoo?.ebitda),
    totalCash: pickNumber(yahoo?.totalCash),
    totalDebt: pickNumber(yahoo?.totalDebt),
    revenueGrowth: pickNumber(yahoo?.revenueGrowth),
    grossMargin: pickNumber(yahoo?.grossMargin),
    operatingMargin: pickNumber(yahoo?.operatingMargin),
  };
}
