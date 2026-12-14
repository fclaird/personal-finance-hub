import type Database from "better-sqlite3";

import type { DataMode } from "@/lib/dataMode";
import { parseFlavor, type FlavorId } from "@/lib/flavor";
import { logError, logLine } from "@/lib/log";
import { isUsEquityRegularSessionOpen } from "@/lib/market/usEquitySession";

import { decidePhonePush, phoneContentHash, type PushClock } from "@/lib/phoneCharts/cadence";

import { listPhoneDrawings } from "@/lib/charts/drawingStore";
import { readChartIndicatorSettings } from "@/lib/charts/indicatorSettingsStore";
import { loadPhoneCandles } from "@/lib/phoneCharts/candles";
import { toPhoneMaRibbon } from "@/lib/phoneCharts/ma";
import { phoneCandleSymbols, loadPhoneSnapshot } from "@/lib/phoneCharts/snapshot";
import { isPhoneInterval, type PhoneCandleBook, type PhoneInterval, type PhonePush, type PhoneSeries } from "@/lib/phoneCharts/protocol";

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

/** The push time is the series as-of. The cache fetch time is not, or a just-sent daily history looks stale. */
export function stampCandleAsOf(candles: PhoneCandleBook, asOf: string): PhoneCandleBook {
  const out: PhoneCandleBook = {};
  for (const [symbol, series] of Object.entries(candles)) {
    const next: Partial<Record<PhoneInterval, PhoneSeries>> = {};
    for (const [interval, slot] of Object.entries(series ?? {})) {
      if (!slot || !isPhoneInterval(interval)) continue;
      next[interval] = { asOf, bars: slot.bars };
    }
    if (Object.keys(next).length > 0) out[symbol] = next;
  }
  return out;
}

export function buildPhonePush(
  db: Database.Database,
  opts: { flavor: FlavorId; dataMode: DataMode; asOf: string },
): PhonePush {
  const snapshot = loadPhoneSnapshot(db, opts);
  const symbols = phoneCandleSymbols(snapshot);
  const candles = stampCandleAsOf(loadPhoneCandles(db, symbols), opts.asOf);
  const drawings = listPhoneDrawings(db, symbols);
  const stored = readChartIndicatorSettings(db);
  const ma = stored ? toPhoneMaRibbon(stored) : undefined;
  return { snapshot, candles, drawings, ...(ma ? { ma } : {}) };
}

const pushClock: PushClock = { lastAt: 0, hash: null };

export function resetPushClock(): void {
  pushClock.lastAt = 0;
  pushClock.hash = null;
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
  },
): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  const line = deps.logLine ?? logLine;
  try {
    if (!phoneChartsTarget(deps.env ?? process.env)) return { ok: true, skipped: true, reason: "disabled" };
    const now = deps.now ?? Date.now();
    const rth = deps.rth ?? isUsEquityRegularSessionOpen(new Date(now));
    const clock = deps.clock ?? pushClock;
    const force = opts.force === true;
    if (!force) {
      const early = decidePhonePush({ now, rth, hash: clock.hash ?? "", clock, force: false });
      if (early.reason === "throttled") return { ok: true, skipped: true, reason: "throttled" };
    }
    const body = buildPhonePush(deps.db, opts);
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
    const body = buildPhonePush(db, opts);
    return await deliverPhonePush(body, deps);
  } catch (error) {
    logError("phone_charts_push", error);
    return { ok: false };
  }
}
