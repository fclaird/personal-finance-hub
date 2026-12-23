export type YahooCompanyOverview = {
  companyName: string | null;
  exchange: string | null;
  sector: string | null;
  industry: string | null;
  ceo: string | null;
  hq: string | null;
  website: string | null;
  employees: number | null;
  ipoDate: string | null;
  isin: string | null;
  description: string | null;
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

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function rawOf(value: unknown): number | null {
  if (value && typeof value === "object" && "raw" in value) return num((value as { raw?: unknown }).raw);
  return num(value);
}

function textOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function ymdFromUnix(seconds: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const ms = seconds > 1e12 ? seconds : seconds * 1000;
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function joinHq(profile: Record<string, unknown>): string | null {
  const parts = [textOf(profile.city), textOf(profile.state), textOf(profile.country)].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

function ceoFromOfficers(profile: Record<string, unknown>): string | null {
  const officers = profile.companyOfficers;
  if (!Array.isArray(officers)) return null;
  for (const officer of officers) {
    if (!officer || typeof officer !== "object") continue;
    const row = officer as Record<string, unknown>;
    const title = (textOf(row.title) ?? "").toLowerCase();
    const name = textOf(row.name);
    if (!name) continue;
    if (title.includes("chief executive") || title === "ceo" || title.includes("ceo")) return name;
  }
  const first = officers[0];
  if (first && typeof first === "object") return textOf((first as Record<string, unknown>).name);
  return null;
}

function normalizeYield(v: number | null): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  if (v > 1 && v <= 100) return v / 100;
  return v >= 0 ? v : null;
}

function positive(v: number | null): number | null {
  return v != null && v > 0 ? v : null;
}

/** Parse Yahoo quoteSummary modules used by the company overview. Missing fields stay null. */
export function parseYahooCompanyOverview(payload: unknown): YahooCompanyOverview | null {
  const root = payload as { quoteSummary?: { result?: Array<Record<string, unknown>> } };
  const row = root?.quoteSummary?.result?.[0];
  if (!row) return null;
  const price = (row.price ?? {}) as Record<string, unknown>;
  const stats = (row.defaultKeyStatistics ?? {}) as Record<string, unknown>;
  const profile = (row.assetProfile ?? {}) as Record<string, unknown>;
  const financial = (row.financialData ?? {}) as Record<string, unknown>;
  const summary = (row.summaryDetail ?? {}) as Record<string, unknown>;

  const last = rawOf(price.regularMarketPrice);
  const trailingEps = rawOf(stats.trailingEps) ?? rawOf(financial.trailingEps);
  const peFromYahoo = rawOf(summary.trailingPE) ?? rawOf(stats.trailingPE);
  const peComputed = last != null && last > 0 && trailingEps != null && trailingEps !== 0 ? last / trailingEps : null;

  return {
    companyName: textOf(price.longName) ?? textOf(price.shortName),
    exchange: textOf(price.exchangeName) ?? textOf(price.exchange),
    sector: textOf(profile.sector),
    industry: textOf(profile.industry),
    ceo: ceoFromOfficers(profile),
    hq: joinHq(profile),
    website: textOf(profile.website),
    employees: positive(rawOf(profile.fullTimeEmployees)),
    ipoDate: ymdFromUnix(rawOf(price.firstTradeDateEpoch) ?? rawOf(price.firstTradeDateMilliseconds)),
    isin: textOf(stats.isin) ?? textOf(price.isin),
    description: textOf(profile.longBusinessSummary),
    marketCap: positive(rawOf(price.marketCap) ?? rawOf(summary.marketCap)),
    enterpriseValue: rawOf(stats.enterpriseValue),
    peTtm: peFromYahoo ?? peComputed,
    peForward: rawOf(stats.forwardPE) ?? rawOf(summary.forwardPE),
    ps: rawOf(summary.priceToSalesTrailing12Months) ?? rawOf(stats.priceToSalesTrailing12Months),
    pb: rawOf(stats.priceToBook),
    epsTtm: trailingEps,
    revenueTtm: rawOf(financial.totalRevenue),
    netMargin: rawOf(financial.profitMargins),
    roe: rawOf(financial.returnOnEquity),
    debtEquity: rawOf(financial.debtToEquity),
    freeCashFlow: rawOf(financial.freeCashflow),
    week52High: positive(rawOf(summary.fiftyTwoWeekHigh)),
    week52Low: positive(rawOf(summary.fiftyTwoWeekLow)),
    avgVol: positive(rawOf(summary.averageVolume) ?? rawOf(price.averageDailyVolume3Month)),
    sharesOutstanding: positive(rawOf(stats.sharesOutstanding) ?? rawOf(price.sharesOutstanding)),
    beta: rawOf(summary.beta) ?? rawOf(stats.beta),
    divYield: normalizeYield(rawOf(summary.dividendYield) ?? rawOf(summary.yield)),
    netIncomeTtm: rawOf(financial.netIncomeToCommon) ?? rawOf(stats.netIncomeToCommon),
    ebitda: rawOf(financial.ebitda),
    totalCash: rawOf(financial.totalCash),
    totalDebt: rawOf(financial.totalDebt),
    revenueGrowth: rawOf(financial.revenueGrowth),
    grossMargin: rawOf(financial.grossMargins),
    operatingMargin: rawOf(financial.operatingMargins),
  };
}
