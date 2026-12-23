import { withDeadline } from "@/lib/async/deadline";
import {
  computeValuationCheck,
  emptyValuationCheck,
  fmpSourceFromSlice,
  mergeFmpValuation,
  secSourceFromSlice,
  secValuationFromCompanyFacts,
  yahooSourceFromSlice,
  type ValuationCheckPayload,
  type YahooValuationSlice,
} from "@/lib/companyOverview/valuationCheck";
import {
  readValuationCheck,
  VALUATION_CHECK_FRESH_TTL_MS,
  valuationCheckCacheFreshness,
  writeValuationCheck,
} from "@/lib/companyOverview/valuationCheckStore";
import { getDb } from "@/lib/db";
import { logError } from "@/lib/log";
import { fetchWithTimeout } from "@/lib/net/upstream";
import { lookupSecCompanyEntry } from "@/lib/openData/secCompanyTickers";
import { secFetchText } from "@/lib/sec/secFetch";
import { cacheGet, cacheSet, ensureScreenerSchema } from "@/lib/screener/store";

const FMP_ENV = "FMP_API_KEY";
const FMP_TIMEOUT_MS = 8_000;
const SEC_TIMEOUT_MS = 10_000;
const LOAD_TIMEOUT_MS = 12_000;
const FACTS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FMP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function fmpKey(): string | null {
  const value = process.env[FMP_ENV]?.trim();
  return value ? value : null;
}

function yahooFingerprint(yahoo: YahooValuationSlice | null): string {
  if (!yahoo) return "none";
  return [yahoo.marketCap, yahoo.enterpriseValue, yahoo.sharesOutstanding, yahoo.totalDebt, yahoo.totalCash]
    .map((value) => (value == null ? "" : String(value)))
    .join("|");
}

function cachedFingerprint(payload: ValuationCheckPayload): string {
  const yahoo = payload.sourcesChecked.find((row) => row.id === "yahoo");
  if (!yahoo || yahoo.status !== "ok") return "none";
  return [yahoo.marketCap, yahoo.enterpriseValue, yahoo.sharesOutstanding, yahoo.totalDebt, yahoo.cash]
    .map((value) => (value == null ? "" : String(value)))
    .join("|");
}

async function fetchFmpJson(path: string): Promise<unknown | null> {
  const key = fmpKey();
  if (!key) return null;
  const url = `https://financialmodelingprep.com/stable/${path}${path.includes("?") ? "&" : "?"}apikey=${encodeURIComponent(key)}`;
  try {
    const resp = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, FMP_TIMEOUT_MS);
    if (resp.status === 401 || resp.status === 402 || resp.status === 403 || resp.status === 429) return null;
    if (!resp.ok) return null;
    return (await resp.json()) as unknown;
  } catch (e) {
    logError("fmp_valuation", e);
    return null;
  }
}

async function cachedFmpJson(cacheKey: string, path: string): Promise<unknown | null> {
  const db = getDb();
  ensureScreenerSchema(db);
  const now = Date.now();
  const hit = cacheGet(db, cacheKey, now);
  if (hit) {
    try {
      return JSON.parse(hit) as unknown;
    } catch {
      return null;
    }
  }
  const json = await fetchFmpJson(path);
  if (json == null) return null;
  cacheSet(db, cacheKey, JSON.stringify(json), new Date(now).toISOString(), new Date(now + FMP_CACHE_TTL_MS).toISOString());
  return json;
}

async function loadFmpSource(symbol: string): Promise<ReturnType<typeof fmpSourceFromSlice>> {
  if (!fmpKey()) return fmpSourceFromSlice(null, "unavailable", "FMP_API_KEY is not set");
  const encoded = encodeURIComponent(symbol);
  const [profile, enterprise, shares] = await Promise.all([
    cachedFmpJson(`fmp:profile:${symbol}`, `profile?symbol=${encoded}`),
    cachedFmpJson(`fmp:enterprise-values:${symbol}`, `enterprise-values?symbol=${encoded}&limit=1`),
    cachedFmpJson(`fmp:shares-float:${symbol}`, `shares-float?symbol=${encoded}`),
  ]);
  if (profile == null && enterprise == null && shares == null) {
    return fmpSourceFromSlice(null, "unavailable", "FMP profile, enterprise-values, and shares-float were unavailable");
  }
  return fmpSourceFromSlice(mergeFmpValuation(profile, enterprise, shares), "ok", null);
}

async function loadSecFactsJson(symbol: string): Promise<unknown | null> {
  const entry = await lookupSecCompanyEntry(symbol);
  if (!entry) return null;
  const cik10 = String(Math.trunc(entry.cik)).padStart(10, "0");
  const db = getDb();
  ensureScreenerSchema(db);
  const now = Date.now();
  const cacheKey = `sec:companyfacts:${cik10}`;
  const cached = cacheGet(db, cacheKey, now);
  const text = cached ?? (await secFetchText(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik10}.json`, 24 * 1024 * 1024));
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

async function loadSecSource(symbol: string, yahooShares: number | null): Promise<ReturnType<typeof secSourceFromSlice>> {
  try {
    const facts = await loadSecFactsJson(symbol);
    if (!facts) return secSourceFromSlice(null, "unavailable", "SEC companyfacts unavailable");
    return secSourceFromSlice(secValuationFromCompanyFacts(facts, yahooShares), "ok", null);
  } catch (e) {
    logError("sec_valuation", e);
    return secSourceFromSlice(null, "unavailable", "SEC companyfacts unavailable");
  }
}

async function refreshValuationCheck(symbol: string, yahoo: YahooValuationSlice | null): Promise<ValuationCheckPayload> {
  const yahooSource = yahooSourceFromSlice(yahoo);
  const [fmp, sec] = await Promise.all([
    loadFmpSource(symbol).catch((e) => {
      logError("fmp_valuation_load", e);
      return fmpSourceFromSlice(null, "unavailable", "FMP unavailable");
    }),
    loadSecSource(symbol, yahoo?.sharesOutstanding ?? null),
  ]);
  const now = Date.now();
  const payload = computeValuationCheck({
    yahoo: yahooSource,
    fmp,
    sec,
    fetchedAt: new Date(now).toISOString(),
    cache: false,
    stale: false,
  });
  writeValuationCheck(getDb(), {
    symbol,
    payload,
    fetchedAt: payload.fetchedAt ?? new Date(now).toISOString(),
    expiresAt: new Date(now + VALUATION_CHECK_FRESH_TTL_MS).toISOString(),
  });
  return payload;
}

/**
 * Cached Yahoo / FMP / SEC valuation cross-check.
 * Fresh cache returns immediately when Yahoo inputs are unchanged.
 * Missing sources stay listed as unavailable; figures are never filled in.
 */
export async function loadValuationCheck(
  symbol: string,
  yahoo: YahooValuationSlice | null,
): Promise<ValuationCheckPayload> {
  const db = getDb();
  const cached = readValuationCheck(db, symbol);
  const now = Date.now();
  const fingerprint = yahooFingerprint(yahoo);

  if (cached && valuationCheckCacheFreshness(cached, now) === "fresh" && cachedFingerprint(cached.payload) === fingerprint) {
    return { ...cached.payload, cache: true, stale: false };
  }

  try {
    return await withDeadline(LOAD_TIMEOUT_MS, () => refreshValuationCheck(symbol, yahoo));
  } catch (e) {
    logError("valuation_check_refresh", e);
    if (cached) return { ...cached.payload, cache: true, stale: true };
    return emptyValuationCheck("Valuation cross-check timed out");
  }
}
