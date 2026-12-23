import type Database from "better-sqlite3";

import { withDeadline } from "@/lib/async/deadline";
import {
  emptyForwardConsensus,
  labelForwardAnnualEstimates,
  mergeForwardConsensus,
  parseFmpAnnualEstimates,
  parseYahooEarningsTrend,
  parseYahooPriceSlice,
  snapshotHasConsensus,
  type FmpAnnualEstimate,
  type ForwardConsensusSnapshot,
} from "@/lib/companyOverview/forwardConsensusParse";
import {
  CONSENSUS_FRESH_TTL_MS,
  consensusCacheFreshness,
  readForwardConsensus,
  readForwardConsensusMany,
  writeForwardConsensus,
  type ConsensusCacheRow,
} from "@/lib/companyOverview/forwardConsensusStore";
import { getDb } from "@/lib/db";
import { logError } from "@/lib/log";
import { fetchYahooQuoteSummaryJson } from "@/lib/market/yahooAssetProfile";
import { fetchWithTimeout } from "@/lib/net/upstream";

const FMP_TIMEOUT_MS = 8_000;
const YAHOO_TIMEOUT_MS = 8_000;
const LOAD_TIMEOUT_MS = 10_000;
const HYDRATE_BATCH = 24;
const HYDRATE_CONCURRENCY = 3;
const FMP_ENV = "FMP_API_KEY";

const refreshInFlight = new Set<string>();
let hydrateChain: Promise<void> = Promise.resolve();
let hydrateRunning = false;

export type LoadedForwardConsensus = ForwardConsensusSnapshot & {
  stale: boolean;
  cache: boolean;
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function fmpKey(): string | null {
  const value = process.env[FMP_ENV]?.trim();
  return value ? value : null;
}

export function isFmpConfigured(): boolean {
  return fmpKey() != null;
}

async function fetchFmpAnnualJson(symbol: string): Promise<unknown | null> {
  const key = fmpKey();
  if (!key) return null;
  const url = `https://financialmodelingprep.com/stable/analyst-estimates?symbol=${encodeURIComponent(symbol)}&period=annual&limit=6&apikey=${encodeURIComponent(key)}`;
  try {
    const resp = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, FMP_TIMEOUT_MS);
    if (resp.status === 402 || resp.status === 429 || resp.status === 401 || resp.status === 403) return null;
    if (!resp.ok) return null;
    return (await resp.json()) as unknown;
  } catch (e) {
    logError("fmp_analyst_estimates", e);
    return null;
  }
}

async function fetchYahooTrendJson(symbol: string): Promise<Record<string, unknown> | null> {
  try {
    return await withDeadline(YAHOO_TIMEOUT_MS, () => fetchYahooQuoteSummaryJson(symbol, "earningsTrend,price"));
  } catch (e) {
    logError("yahoo_earnings_trend", e);
    return null;
  }
}

export type ConsensusLabelOpts = { lastReportedEnd?: string | null; lastReportedFy?: number | null };

function labeledFmp(raw: FmpAnnualEstimate[], opts?: ConsensusLabelOpts): FmpAnnualEstimate[] {
  return labelForwardAnnualEstimates(raw, {
    lastReportedEnd: opts?.lastReportedEnd,
    lastReportedFy: opts?.lastReportedFy,
    today: todayIso(),
    limit: 6,
  });
}

function withLabels(snapshot: ForwardConsensusSnapshot, opts?: ConsensusLabelOpts): ForwardConsensusSnapshot {
  return { ...snapshot, fmpAnnual: labeledFmp(snapshot.fmpAnnual, opts) };
}

async function refreshConsensusCache(symbol: string): Promise<ForwardConsensusSnapshot | null> {
  const [fmpJson, yahooJson] = await Promise.all([fetchFmpAnnualJson(symbol), fetchYahooTrendJson(symbol)]);
  const fmpAnnual = fmpJson ? parseFmpAnnualEstimates(fmpJson) : [];
  const yahooTrend = yahooJson ? parseYahooEarningsTrend(yahooJson) : [];
  const price = yahooJson ? parseYahooPriceSlice(yahooJson) : { lastPrice: null, marketCap: null };
  if (fmpAnnual.length === 0 && yahooTrend.length === 0 && price.lastPrice == null) return null;
  const now = Date.now();
  const snapshot = mergeForwardConsensus({
    symbol,
    fmpAnnual,
    yahooTrend,
    lastPrice: price.lastPrice,
    yahooMarketCap: price.marketCap,
    fetchedAt: new Date(now).toISOString(),
  });
  writeForwardConsensus(getDb(), {
    symbol,
    payload: snapshot,
    fetchedAt: snapshot.fetchedAt ?? new Date(now).toISOString(),
    expiresAt: new Date(now + CONSENSUS_FRESH_TTL_MS).toISOString(),
  });
  return snapshot;
}

function scheduleRefresh(symbol: string): void {
  if (refreshInFlight.has(symbol)) return;
  refreshInFlight.add(symbol);
  void refreshConsensusCache(symbol)
    .catch((e) => logError("forward_consensus_refresh", e))
    .finally(() => {
      refreshInFlight.delete(symbol);
    });
}

function loadedFromCache(row: ConsensusCacheRow, stale: boolean, opts?: ConsensusLabelOpts): LoadedForwardConsensus {
  return { ...withLabels(row.payload, opts), stale, cache: true };
}

/**
 * Cached FMP annual + Yahoo earningsTrend for one ticker.
 * Fresh cache returns immediately. Stale cache returns immediately and refreshes in the background.
 * A miss waits with a deadline, then falls back to any stored row or an empty snapshot.
 */
export async function loadForwardConsensus(
  symbol: string,
  opts?: ConsensusLabelOpts,
): Promise<LoadedForwardConsensus> {
  const db = getDb();
  const cached = readForwardConsensus(db, symbol);
  const now = Date.now();

  if (cached) {
    const freshness = consensusCacheFreshness(cached, now);
    if (freshness === "fresh") return loadedFromCache(cached, false, opts);
    scheduleRefresh(symbol);
    if (freshness === "stale" || freshness === "expired" || freshness === "mismatch") {
      if (freshness === "mismatch") {
        try {
          const refreshed = await withDeadline(LOAD_TIMEOUT_MS, () => refreshConsensusCache(symbol));
          if (refreshed) return { ...withLabels(refreshed, opts), stale: false, cache: false };
        } catch (e) {
          logError("forward_consensus_refresh_mismatch", e);
        }
      }
      return loadedFromCache(cached, true, opts);
    }
  }

  try {
    const parsed = await withDeadline(LOAD_TIMEOUT_MS, () => refreshConsensusCache(symbol));
    if (parsed) return { ...withLabels(parsed, opts), stale: false, cache: false };
  } catch (e) {
    logError("forward_consensus_fetch", e);
  }

  return { ...emptyForwardConsensus(symbol), stale: false, cache: false };
}

/** Cache-only read. Never hits FMP or Yahoo. */
export function peekForwardConsensus(
  symbol: string,
  db: Database.Database = getDb(),
  opts?: ConsensusLabelOpts,
): LoadedForwardConsensus | null {
  const cached = readForwardConsensus(db, symbol);
  if (!cached) return null;
  const freshness = consensusCacheFreshness(cached, Date.now());
  return loadedFromCache(cached, freshness !== "fresh", opts);
}

export function peekForwardConsensusMany(
  symbols: readonly string[],
  db: Database.Database = getDb(),
): Map<string, LoadedForwardConsensus> {
  const rows = readForwardConsensusMany(db, symbols);
  const now = Date.now();
  const out = new Map<string, LoadedForwardConsensus>();
  for (const [symbol, row] of rows) {
    out.set(symbol, loadedFromCache(row, consensusCacheFreshness(row, now) !== "fresh"));
  }
  return out;
}

async function mapPool<T>(items: readonly T[], concurrency: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      await fn(items[index]!);
    }
  }
  const n = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: n }, () => worker()));
}

function symbolsNeedingHydration(db: Database.Database, symbols: readonly string[]): string[] {
  const cached = readForwardConsensusMany(db, symbols);
  const now = Date.now();
  const missing: string[] = [];
  for (const raw of symbols) {
    const symbol = raw.trim().toUpperCase();
    if (!symbol) continue;
    const row = cached.get(symbol);
    if (!row) {
      missing.push(symbol);
      continue;
    }
    const freshness = consensusCacheFreshness(row, now);
    if (freshness !== "fresh") missing.push(symbol);
  }
  return missing;
}

/**
 * Bounded background hydrate. Does not block the caller.
 * Each pass fetches at most HYDRATE_BATCH symbols with small concurrency.
 */
export function scheduleForwardConsensusHydration(symbols: readonly string[]): void {
  const unique = [...new Set(symbols.map((item) => item.trim().toUpperCase()).filter(Boolean))];
  if (unique.length === 0) return;
  hydrateChain = hydrateChain
    .then(async () => {
      if (hydrateRunning) return;
      hydrateRunning = true;
      try {
        const db = getDb();
        const needed = symbolsNeedingHydration(db, unique).slice(0, HYDRATE_BATCH);
        await mapPool(needed, HYDRATE_CONCURRENCY, async (symbol) => {
          try {
            await refreshConsensusCache(symbol);
          } catch (e) {
            logError("forward_consensus_hydrate", e);
          }
        });
      } finally {
        hydrateRunning = false;
      }
    })
    .catch((e) => logError("forward_consensus_hydrate_chain", e));
}

/** Await a bounded hydrate for an explicit refresh click. */
export async function hydrateForwardConsensusNow(symbols: readonly string[]): Promise<number> {
  const unique = [...new Set(symbols.map((item) => item.trim().toUpperCase()).filter(Boolean))];
  const db = getDb();
  const needed = symbolsNeedingHydration(db, unique).slice(0, HYDRATE_BATCH);
  let ok = 0;
  await mapPool(needed, HYDRATE_CONCURRENCY, async (symbol) => {
    try {
      const snap = await refreshConsensusCache(symbol);
      if (snap && snapshotHasConsensus(snap)) ok += 1;
    } catch (e) {
      logError("forward_consensus_hydrate_now", e);
    }
  });
  return ok;
}

export { snapshotHasConsensus };
