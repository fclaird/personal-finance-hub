import { withDeadline } from "@/lib/async/deadline";
import { parseFinnhubEarningsHistory, parseLocalEarningsRaw, type EarningsPrint } from "@/lib/companyOverview/earningsBeat";
import { listCompanyFilings, type RecentFiling } from "@/lib/companyOverview/filingsList";
import {
  mergeCompanyStats,
  pickNumber,
  pickPositive,
  pickString,
  schwabSliceFromProfile,
  type CompanyStats,
  type SecOverviewSlice,
} from "@/lib/companyOverview/mergeFundamentals";
import { secTtmFromCompanyFacts } from "@/lib/companyOverview/secFacts";
import type { CompanyEarningsView, CompanyOverviewPayload, CompanyProfileView } from "@/lib/companyOverview/types";
import { loadForwardConsensus } from "@/lib/companyOverview/forwardConsensus";
import { upcomingConsensusEstimates } from "@/lib/companyOverview/forwardConsensusParse";
import { loadValuationCheck } from "@/lib/companyOverview/loadValuationCheck";
import { emptyValuationCheck, type YahooValuationSlice } from "@/lib/companyOverview/valuationCheck";
import { parseYahooCompanyOverview, type YahooCompanyOverview } from "@/lib/companyOverview/yahooParse";
import { getDb } from "@/lib/db";
import {
  fetchFinnhubEarningsCalendar,
  fetchFinnhubEarningsHistory,
  fetchFinnhubPeers,
  isFinnhubConfigured,
} from "@/lib/earnings/finnhub";
import { listEarningsEventsForSymbol } from "@/lib/earnings/store";
import { fetchYahooQuoteSummaryJson } from "@/lib/market/yahooAssetProfile";
import { lookupSecCompanyEntry } from "@/lib/openData/secCompanyTickers";
import { resolveIssuerIdentity } from "@/lib/openData/resolveIssuerIdentity";
import { fetchEnrichedCompanyProfile } from "@/lib/schwab/companyProfile";
import { fetchEdgarSubmissions } from "@/lib/sec/edgarSubmissions";
import { secFetchText } from "@/lib/sec/secFetch";
import { cacheGet, cacheSet, ensureScreenerSchema } from "@/lib/screener/store";

const PROVIDER_TIMEOUT_MS = 8_000;
const SEC_TIMEOUT_MS = 10_000;
const YAHOO_MODULES =
  "assetProfile,defaultKeyStatistics,financialData,summaryDetail,price,calendarEvents";

function addDaysIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

async function settledValue<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

async function loadYahoo(symbol: string): Promise<YahooCompanyOverview | null> {
  const json = await fetchYahooQuoteSummaryJson(symbol, YAHOO_MODULES);
  if (!json) return null;
  return parseYahooCompanyOverview(json);
}

async function loadSec(symbol: string): Promise<{
  slice: SecOverviewSlice;
  filings: RecentFiling[];
  name: string | null;
} | null> {
  const entry = await lookupSecCompanyEntry(symbol);
  if (!entry) return null;
  const padded = String(Math.trunc(entry.cik)).padStart(10, "0");
  const db = getDb();
  ensureScreenerSchema(db);
  const now = Date.now();
  const cacheKey = `sec:companyfacts:${padded}`;
  const cached = cacheGet(db, cacheKey, now);
  const factsText =
    cached ??
    (await secFetchText(`https://data.sec.gov/api/xbrl/companyfacts/CIK${padded}.json`));
  if (factsText && !cached) {
    cacheSet(db, cacheKey, factsText, new Date(now).toISOString(), new Date(now + 24 * 60 * 60 * 1000).toISOString());
  }
  let factsJson: unknown = null;
  if (factsText) {
    try {
      factsJson = JSON.parse(factsText) as unknown;
    } catch {
      factsJson = null;
    }
  }
  const ttm = factsJson
    ? secTtmFromCompanyFacts(factsJson)
    : {
        revenueTtm: null,
        epsTtm: null,
        netIncomeTtm: null,
        freeCashFlow: null,
        employees: null,
        employeesYearAgo: null,
      };
  const subs = await fetchEdgarSubmissions(entry.cik);
  const filings = subs ? listCompanyFilings(subs.recent, entry.cik, 200) : [];
  return {
    slice: { ...ttm, cik: entry.cik },
    filings,
    name: entry.title,
  };
}

function localEarningsView(symbol: string): CompanyEarningsView {
  const today = todayIso();
  const events = listEarningsEventsForSymbol(symbol, 16);
  const upcoming = events
    .filter((row) => row.earnings_date >= today)
    .sort((a, b) => a.earnings_date.localeCompare(b.earnings_date))[0];
  const parsed = upcoming ? parseLocalEarningsRaw(upcoming.raw_json) : parseLocalEarningsRaw(null);
  return {
    nextDate: upcoming?.earnings_date ?? null,
    nextTime: upcoming?.time_of_day ?? null,
    epsEstimate: parsed.epsEstimate,
    revenueEstimate: parsed.revenueEstimate,
    epsEstimateSource: parsed.epsEstimate != null ? "local" : null,
    revenueEstimateSource: parsed.revenueEstimate != null ? "local" : null,
    history: [],
  };
}

async function loadFinnhub(symbol: string): Promise<{
  earnings: CompanyEarningsView;
  peers: string[];
} | null> {
  if (!isFinnhubConfigured()) return null;
  const from = addDaysIso(-21);
  const to = addDaysIso(90);
  const [calendar, history, peers] = await Promise.all([
    fetchFinnhubEarningsCalendar(from, to, symbol).catch(() => []),
    fetchFinnhubEarningsHistory(symbol).catch(() => []),
    fetchFinnhubPeers(symbol).catch(() => []),
  ]);
  const today = todayIso();
  const upcoming = calendar
    .filter((row) => (row.symbol ?? "").toUpperCase() === symbol && (row.date ?? "") >= today)
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""))[0];
  const prints: EarningsPrint[] = parseFinnhubEarningsHistory(history, 4);
  return {
    earnings: {
      nextDate: upcoming?.date ?? null,
      nextTime: upcoming?.time ?? null,
      epsEstimate: upcoming?.epsEstimated ?? null,
      revenueEstimate: upcoming?.revenueEstimated ?? null,
      epsEstimateSource: upcoming?.epsEstimated != null ? "finnhub" : null,
      revenueEstimateSource: upcoming?.revenueEstimated != null ? "finnhub" : null,
      history: prints,
    },
    peers: peers.slice(0, 8),
  };
}

function mergeEarnings(
  local: CompanyEarningsView,
  remote: CompanyEarningsView | null,
  consensus?: { epsEstimate: number | null; revenueEstimate: number | null; source: string | null },
): CompanyEarningsView {
  const epsEstimate = pickNumber(local.epsEstimate, remote?.epsEstimate, consensus?.epsEstimate);
  const revenueEstimate = pickNumber(local.revenueEstimate, remote?.revenueEstimate, consensus?.revenueEstimate);
  const epsEstimateSource =
    local.epsEstimate != null
      ? local.epsEstimateSource
      : remote?.epsEstimate != null
        ? remote.epsEstimateSource
        : consensus?.epsEstimate != null
          ? consensus.source
          : null;
  const revenueEstimateSource =
    local.revenueEstimate != null
      ? local.revenueEstimateSource
      : remote?.revenueEstimate != null
        ? remote.revenueEstimateSource
        : consensus?.revenueEstimate != null
          ? consensus.source
          : null;
  return {
    nextDate: local.nextDate ?? remote?.nextDate ?? null,
    nextTime: local.nextTime ?? remote?.nextTime ?? null,
    epsEstimate,
    revenueEstimate,
    epsEstimateSource,
    revenueEstimateSource,
    history: remote?.history?.length ? remote.history : local.history,
  };
}

export async function loadCompanyOverview(symbol: string): Promise<CompanyOverviewPayload> {
  const [schwabResult, yahooResult, secResult, finnhubResult, consensusResult] = await Promise.allSettled([
    withDeadline(PROVIDER_TIMEOUT_MS, () => fetchEnrichedCompanyProfile(symbol)),
    withDeadline(PROVIDER_TIMEOUT_MS, () => loadYahoo(symbol)),
    withDeadline(SEC_TIMEOUT_MS, () => loadSec(symbol)),
    withDeadline(PROVIDER_TIMEOUT_MS, () => loadFinnhub(symbol)),
    withDeadline(PROVIDER_TIMEOUT_MS, () => loadForwardConsensus(symbol)),
  ]);

  const schwab = schwabResult.status === "fulfilled" ? schwabResult.value : null;
  const yahoo = yahooResult.status === "fulfilled" ? yahooResult.value : null;
  const sec = secResult.status === "fulfilled" ? secResult.value : null;
  const finnhub = finnhubResult.status === "fulfilled" ? finnhubResult.value : null;
  const consensus = consensusResult.status === "fulfilled" ? consensusResult.value : null;
  const upcoming = upcomingConsensusEstimates(consensus);

  const identity = await settledValue(
    withDeadline(4_000, () => resolveIssuerIdentity(symbol, { schwabCompanyName: schwab?.companyName })),
  );

  let localEarnings: CompanyEarningsView = {
    nextDate: null,
    nextTime: null,
    epsEstimate: null,
    revenueEstimate: null,
    epsEstimateSource: null,
    revenueEstimateSource: null,
    history: [],
  };
  let localOk = false;
  try {
    localEarnings = localEarningsView(symbol);
    localOk = true;
  } catch {
    localOk = false;
  }

  const schwabSlice = schwab ? schwabSliceFromProfile(schwab) : null;
  const stats: CompanyStats = mergeCompanyStats(schwabSlice, yahoo, sec?.slice ?? null);
  const yahooValuation: YahooValuationSlice | null = yahoo
    ? {
        marketCap: yahoo.marketCap,
        enterpriseValue: yahoo.enterpriseValue,
        sharesOutstanding: yahoo.sharesOutstanding,
        totalDebt: yahoo.totalDebt,
        totalCash: yahoo.totalCash,
      }
    : null;
  const valuationCheck =
    (await settledValue(withDeadline(12_000, () => loadValuationCheck(symbol, yahooValuation)))) ??
    emptyValuationCheck("Valuation cross-check unavailable");

  const profile: CompanyProfileView = {
    companyName: pickString(identity?.displayName, schwab?.companyName, yahoo?.companyName, sec?.name),
    exchange: pickString(yahoo?.exchange),
    sector: pickString(schwab?.sector, yahoo?.sector),
    industry: pickString(schwab?.industry, yahoo?.industry),
    ceo: pickString(yahoo?.ceo),
    hq: pickString(yahoo?.hq),
    founded: null,
    ipoDate: pickString(yahoo?.ipoDate),
    website: pickString(yahoo?.website),
    cik: sec?.slice.cik != null ? String(sec.slice.cik) : null,
    isin: pickString(yahoo?.isin),
    description: pickString(yahoo?.description),
    employees: pickPositive(yahoo?.employees, sec?.slice.employees),
    employeesYearAgo: pickPositive(sec?.slice.employeesYearAgo),
  };

  return {
    ok: true,
    symbol,
    profile,
    stats,
    earnings: mergeEarnings(localEarnings, finnhub?.earnings ?? null, {
      epsEstimate: upcoming.epsEstimate,
      revenueEstimate: upcoming.revenueEstimate,
      source: upcoming.source,
    }),
    filings: sec?.filings ?? [],
    peers: finnhub?.peers ?? [],
    sources: {
      schwab: Boolean(
        schwab &&
          (schwab.companyName ||
            schwab.sector ||
            schwab.marketCap != null ||
            schwab.pe != null ||
            schwab.week52High != null),
      ),
      yahoo: yahoo != null,
      sec: sec != null,
      finnhub: finnhub != null,
      localEarnings: localOk,
      fmp: valuationCheck.sourcesChecked.some((row) => row.id === "fmp" && row.status === "ok"),
    },
    valuationCheck,
  };
}
