import { withDeadline } from "@/lib/async/deadline";
import { buildAnnualEpsSeries, buildQuarterlyEpsSeries, type EpsPoint } from "@/lib/companyOverview/epsSeries";
import {
  emptyParsedFinancials,
  parseCompanyFactsFinancials,
  type FinancialPeriod,
  type ParsedXbrlFinancials,
} from "@/lib/companyOverview/secXbrlFinancials";
import {
  cacheFreshness,
  readXbrlCacheByCik,
  readXbrlCacheBySymbol,
  writeXbrlCache,
  XBRL_FRESH_TTL_MS,
} from "@/lib/companyOverview/secXbrlStore";
import { getDb } from "@/lib/db";
import { fetchFinnhubEarningsHistory, isFinnhubConfigured, type FinnhubEarningsHistoryItem } from "@/lib/earnings/finnhub";
import { logError } from "@/lib/log";
import { lookupSecCompanyEntry } from "@/lib/openData/secCompanyTickers";
import { secFetchText } from "@/lib/sec/secFetch";
import { cacheGet, cacheSet, ensureScreenerSchema } from "@/lib/screener/store";

const SEC_TIMEOUT_MS = 12_000;
const FINNHUB_TIMEOUT_MS = 8_000;
const FACTS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export type CompanyFinancialsPayload = {
  ok: true;
  symbol: string;
  cik: string | null;
  entityName: string | null;
  fetchedAt: string | null;
  stale: boolean;
  annual: FinancialPeriod[];
  quarterly: FinancialPeriod[];
  epsAnnual: EpsPoint[];
  epsQuarterly: EpsPoint[];
  sources: { sec: boolean; cache: boolean; finnhub: boolean };
};

const refreshInFlight = new Set<string>();

function padCik10(cik: number): string {
  return String(Math.trunc(cik)).padStart(10, "0");
}

function companyFactsUrl(cik10: string): string {
  return `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik10}.json`;
}

async function fetchCompanyFactsJson(cik10: string): Promise<unknown | null> {
  const db = getDb();
  ensureScreenerSchema(db);
  const now = Date.now();
  const cacheKey = `sec:companyfacts:${cik10}`;
  const cached = cacheGet(db, cacheKey, now);
  const text = cached ?? (await secFetchText(companyFactsUrl(cik10), 24 * 1024 * 1024));
  if (text && !cached) {
    cacheSet(db, cacheKey, text, new Date(now).toISOString(), new Date(now + FACTS_CACHE_TTL_MS).toISOString());
  }
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function refreshParsedCache(symbol: string, cik10: string): Promise<ParsedXbrlFinancials | null> {
  const json = await fetchCompanyFactsJson(cik10);
  if (!json) return null;
  const parsed = parseCompanyFactsFinancials(json);
  const now = Date.now();
  writeXbrlCache(getDb(), {
    cik: cik10,
    symbol,
    payload: parsed,
    fetchedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + XBRL_FRESH_TTL_MS).toISOString(),
  });
  return parsed;
}

function scheduleRefresh(symbol: string, cik10: string): void {
  if (refreshInFlight.has(cik10)) return;
  refreshInFlight.add(cik10);
  void refreshParsedCache(symbol, cik10)
    .catch((e) => logError("sec_xbrl_refresh", e))
    .finally(() => {
      refreshInFlight.delete(cik10);
    });
}

async function loadFinnhubHistory(symbol: string): Promise<FinnhubEarningsHistoryItem[]> {
  if (!isFinnhubConfigured()) return [];
  try {
    return await withDeadline(FINNHUB_TIMEOUT_MS, () => fetchFinnhubEarningsHistory(symbol));
  } catch {
    return [];
  }
}

function payloadFromParsed(opts: {
  symbol: string;
  cik: string | null;
  parsed: ParsedXbrlFinancials;
  fetchedAt: string | null;
  stale: boolean;
  cache: boolean;
  history: FinnhubEarningsHistoryItem[];
}): CompanyFinancialsPayload {
  return {
    ok: true,
    symbol: opts.symbol,
    cik: opts.cik ?? opts.parsed.cik,
    entityName: opts.parsed.entityName,
    fetchedAt: opts.fetchedAt,
    stale: opts.stale,
    annual: opts.parsed.annual,
    quarterly: opts.parsed.quarterly,
    epsAnnual: buildAnnualEpsSeries(opts.parsed.annual, opts.history),
    epsQuarterly: buildQuarterlyEpsSeries(opts.parsed.quarterly, opts.history),
    sources: {
      sec: opts.parsed.annual.length > 0 || opts.parsed.quarterly.length > 0,
      cache: opts.cache,
      finnhub: opts.history.length > 0,
    },
  };
}

/**
 * Cached annual/quarterly financials for one ticker.
 * Fresh cache returns immediately. Stale cache returns immediately and refreshes in the background.
 * A miss waits on SEC with a deadline, then falls back to any stored row.
 */
export async function loadCompanyFinancials(symbol: string): Promise<CompanyFinancialsPayload> {
  const db = getDb();
  const historyPromise = loadFinnhubHistory(symbol);
  const entry = await lookupSecCompanyEntry(symbol).catch(() => null);
  const cik10 = entry ? padCik10(entry.cik) : null;
  const cached = cik10 ? readXbrlCacheByCik(db, cik10) : readXbrlCacheBySymbol(db, symbol);
  const now = Date.now();
  const history = await historyPromise;

  if (cached) {
    const freshness = cacheFreshness(cached, now);
    if (freshness === "fresh") {
      return payloadFromParsed({
        symbol,
        cik: cached.cik,
        parsed: cached.payload,
        fetchedAt: cached.fetchedAt,
        stale: false,
        cache: true,
        history,
      });
    }
    if (cik10) scheduleRefresh(symbol, cik10);
    if (freshness === "stale" || freshness === "expired" || freshness === "mismatch") {
      if (freshness === "mismatch" && cik10) {
        try {
          const refreshed = await withDeadline(SEC_TIMEOUT_MS, () => refreshParsedCache(symbol, cik10));
          if (refreshed) {
            return payloadFromParsed({
              symbol,
              cik: cik10,
              parsed: refreshed,
              fetchedAt: new Date().toISOString(),
              stale: false,
              cache: false,
              history,
            });
          }
        } catch (e) {
          logError("sec_xbrl_refresh_mismatch", e);
        }
      }
      return payloadFromParsed({
        symbol,
        cik: cached.cik,
        parsed: cached.payload,
        fetchedAt: cached.fetchedAt,
        stale: true,
        cache: true,
        history,
      });
    }
  }

  if (cik10) {
    try {
      const parsed = await withDeadline(SEC_TIMEOUT_MS, () => refreshParsedCache(symbol, cik10));
      if (parsed) {
        return payloadFromParsed({
          symbol,
          cik: cik10,
          parsed,
          fetchedAt: new Date().toISOString(),
          stale: false,
          cache: false,
          history,
        });
      }
    } catch (e) {
      logError("sec_xbrl_fetch", e);
    }
  }

  return payloadFromParsed({
    symbol,
    cik: cik10,
    parsed: emptyParsedFinancials(),
    fetchedAt: null,
    stale: false,
    cache: false,
    history,
  });
}
