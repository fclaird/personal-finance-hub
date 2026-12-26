import type Database from "better-sqlite3";

import type { DataMode } from "@/lib/dataMode";
import { parseFlavor, type FlavorId } from "@/lib/flavor";
import { logError, logLine } from "@/lib/log";
import { isUsEquityRegularSessionOpen } from "@/lib/market/usEquitySession";

import type { ChartCandleSource } from "@/lib/charts/loadCandles";

import { decidePhonePush, phoneContentHash, type PushClock } from "@/lib/phoneCharts/cadence";

import { readStoredChartPrefs } from "@/lib/charts/chartPrefsStore";
import { listPhoneDrawings } from "@/lib/charts/drawingStore";
import { loadPhoneCandles } from "@/lib/phoneCharts/candles";
import { toPhoneIchimoku } from "@/lib/phoneCharts/ichimoku";
import { toPhoneMaRibbon } from "@/lib/phoneCharts/ma";
import { loadPhonePerformance } from "@/lib/phoneCharts/performance";
import { fetchPhoneQuotes } from "@/lib/phoneCharts/quotes";
import { phoneCandleSymbols, loadPhoneSnapshot } from "@/lib/phoneCharts/snapshot";
import type { PhonePatternAlert, PhonePerformance, PhonePush, PhoneQuote, PhoneSnapshot } from "@/lib/phoneCharts/protocol";
import { listBookPatternSymbols, listValidBookPatternAlerts, toPhonePatternAlerts } from "@/lib/charts/patternStateStore";

export type PhonePushEnv = {
  PHONE_CHARTS_URL?: string;
  PHONE_CHARTS_TOKEN?: string;
  PHONE_CHARTS_FLAVOR?: string;
  [key: string]: string | undefined;
};

export function phoneChartsFlavor(env: PhonePushEnv = process.env): FlavorId {
  return parseFlavor(env.PHONE_CHARTS_FLAVOR) ?? "main";
}

/** The push stays off until both the pages origin and the bearer token are set. */
export function phoneChartsTarget(env: PhonePushEnv = process.env): { url: string; token: string } | null {
  const url = env.PHONE_CHARTS_URL?.trim() ?? "";
  const token = env.PHONE_CHARTS_TOKEN?.trim() ?? "";
  if (!url || !token) return null;
  if (!/^https?:\/\//i.test(url)) return null;
  return { url: url.replace(/\/$/, ""), token };
}

export type PhoneBuildDeps = {
  now?: number;
  loadSnapshot?: (
    db: Database.Database,
    opts: { flavor: FlavorId; dataMode: DataMode; asOf: string },
  ) => PhoneSnapshot;
  fetchQuotes?: (symbols: string[]) => Promise<Record<string, PhoneQuote>>;
  source?: ChartCandleSource;
  loadPerformance?: (
    db: Database.Database,
    opts: { flavor: FlavorId; dataMode: DataMode; asOf: string; snapshot: PhoneSnapshot; quotes: Record<string, PhoneQuote> },
  ) => PhonePerformance | undefined;
};

export async function buildPhonePush(
  db: Database.Database,
  opts: { flavor: FlavorId; dataMode: DataMode; asOf: string },
  deps: PhoneBuildDeps = {},
): Promise<PhonePush> {
  const now = deps.now ?? (Number.isFinite(Date.parse(opts.asOf)) ? Date.parse(opts.asOf) : Date.now());
  const snapshot = (deps.loadSnapshot ?? loadPhoneSnapshot)(db, opts);
  const symbols = phoneCandleSymbols(snapshot);
  const quoteSymbols = symbols.includes("SPY") ? symbols : [...symbols, "SPY"];
  let fetchedQuotes: Record<string, PhoneQuote> = {};
  try {
    fetchedQuotes = await (deps.fetchQuotes ?? fetchPhoneQuotes)(quoteSymbols);
  } catch (error) {
    logError("phone_charts_quotes", error);
  }
  const quotes: Record<string, PhoneQuote> = {};
  for (const symbol of symbols) {
    const quote = fetchedQuotes[symbol];
    if (quote) quotes[symbol] = quote;
  }
  const candles = await loadPhoneCandles(db, symbols, { now, quotes, source: deps.source });
  const drawings = listPhoneDrawings(db, symbols);
  const stored = readStoredChartPrefs(db);
  const ma = stored ? toPhoneMaRibbon(stored.indicators) : undefined;
  const ichimoku = stored ? toPhoneIchimoku(stored.indicators) : undefined;
  let performance: PhonePerformance | undefined;
  try {
    performance = (deps.loadPerformance ?? loadPhonePerformance)(db, {
      flavor: opts.flavor,
      dataMode: opts.dataMode,
      asOf: opts.asOf,
      snapshot,
      quotes: fetchedQuotes,
    });
  } catch (error) {
    logError("phone_charts_performance", error);
  }
  let alerts: PhonePatternAlert[] | undefined;
  try {
    const book = listBookPatternSymbols(db, { flavor: opts.flavor, dataMode: opts.dataMode, asOf: opts.asOf });
    const live = toPhonePatternAlerts(listValidBookPatternAlerts(db, { symbols: book }));
    if (live.length > 0) alerts = live;
  } catch (error) {
    logError("phone_charts_pattern_alerts", error);
  }
  return {
    snapshot: { ...snapshot, quotes },
    candles,
    drawings,
    ...(ma ? { ma } : {}),
    ...(ichimoku ? { ichimoku } : {}),
    ...(performance ? { performance } : {}),
    ...(alerts ? { alerts } : {}),
  };
}

const pushClock: PushClock = { lastAt: 0, hash: null };
let pushInFlight = false;

export function resetPushClock(): void {
  pushClock.lastAt = 0;
  pushClock.hash = null;
  pushInFlight = false;
}

export async function deliverPhonePush(
  body: PhonePush,
  deps: {
    env?: PhonePushEnv;
    fetchImpl?: typeof fetch;
    log?: (context: string, err: unknown) => void;
    logLine?: (message: string) => void;
  } = {},
): Promise<{ ok: boolean; skipped?: boolean; bytes?: number }> {
  const target = phoneChartsTarget(deps.env ?? process.env);
  if (!target) return { ok: true, skipped: true };
  const fetchImpl = deps.fetchImpl ?? fetch;
  const log = deps.log ?? logError;
  const line = deps.logLine ?? logLine;
  const bytes = new TextEncoder().encode(JSON.stringify(body)).length;
  try {
    const response = await fetchImpl(`${target.url}/api/push`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${target.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      line(`phone_charts_push bytes=${bytes} outcome=http_${response.status}`);
      if (response.status === 429) log("phone_charts_kv_429", new Error("status 429"));
      else log("phone_charts_push", new Error(`status ${response.status}`));
      return { ok: false, bytes };
    }
    line(`phone_charts_push bytes=${bytes} outcome=ok`);
    return { ok: true, bytes };
  } catch (error) {
    const message = error instanceof Error ? error.message : "network";
    line(`phone_charts_push bytes=${bytes} outcome=network`);
    log("phone_charts_push", new Error(message));
    return { ok: false, bytes };
  }
}

/**
 * Push on the scheduler clock, not on every holdings sync.
 * A phone sync-request forces one push. Otherwise the session window and the content hash apply.
 */
export async function maybePushPhoneCharts(
  opts: { flavor: FlavorId; dataMode: DataMode; asOf: string; force?: boolean },
  deps: {
    db: Database.Database;
    env?: PhonePushEnv;
    fetchImpl?: typeof fetch;
    log?: (context: string, err: unknown) => void;
    logLine?: (message: string) => void;
    now?: number;
    rth?: boolean;
    clock?: PushClock;
    loadSnapshot?: PhoneBuildDeps["loadSnapshot"];
    fetchQuotes?: PhoneBuildDeps["fetchQuotes"];
    source?: ChartCandleSource;
  },
): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  const line = deps.logLine ?? logLine;
  let owned = false;
  try {
    if (!phoneChartsTarget(deps.env ?? process.env)) return { ok: true, skipped: true, reason: "disabled" };
    if (pushInFlight) return { ok: true, skipped: true, reason: "in_flight" };
    const now = deps.now ?? Date.now();
    const rth = deps.rth ?? isUsEquityRegularSessionOpen(new Date(now));
    const clock = deps.clock ?? pushClock;
    const force = opts.force === true;
    if (!force) {
      const early = decidePhonePush({ now, rth, hash: clock.hash ?? "", clock, force: false });
      if (early.reason === "throttled") return { ok: true, skipped: true, reason: "throttled" };
    }
    owned = true;
    pushInFlight = true;
    const body = await buildPhonePush(deps.db, opts, {
      now,
      loadSnapshot: deps.loadSnapshot,
      fetchQuotes: deps.fetchQuotes,
      source: deps.source,
    });
    const hash = phoneContentHash(body);
    const decision = decidePhonePush({ now, rth, hash, clock, force });
    if (!decision.push) {
      line("phone_charts_push bytes=0 outcome=unchanged");
      return { ok: true, skipped: true, reason: decision.reason };
    }
    const sent = await deliverPhonePush(body, deps);
    // Back off on failure too: a refused upload (KV cap, 5xx) must not rebuild and resend every tick.
    if (!sent.skipped) clock.lastAt = now;
    if (sent.ok && !sent.skipped) clock.hash = hash;
    return { ok: sent.ok, skipped: sent.skipped, reason: decision.reason };
  } catch (error) {
    (deps.log ?? logError)("phone_charts_push", error);
    return { ok: false, reason: "error" };
  } finally {
    if (owned) pushInFlight = false;
  }
}

/**
 * Outbound push after a Schwab sync. Never throws.
 * A network or HTTP failure leaves the previous phone snapshot where it is.
 */
export async function pushPhoneCharts(
  db: Database.Database,
  opts: { flavor: FlavorId; dataMode: DataMode; asOf: string },
  deps: { env?: PhonePushEnv; fetchImpl?: typeof fetch } = {},
): Promise<{ ok: boolean; skipped?: boolean }> {
  try {
    if (!phoneChartsTarget(deps.env ?? process.env)) return { ok: true, skipped: true };
    const body = await buildPhonePush(db, opts);
    return await deliverPhonePush(body, deps);
  } catch (error) {
    logError("phone_charts_push", error);
    return { ok: false };
  }
}
