import type Database from "better-sqlite3";

import type { DataMode } from "@/lib/dataMode";
import { parseFlavor, type FlavorId } from "@/lib/flavor";
import { logError } from "@/lib/log";

import { loadPhoneCandles } from "@/lib/phoneCharts/candles";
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
  const candles = stampCandleAsOf(loadPhoneCandles(db, phoneCandleSymbols(snapshot)), opts.asOf);
  return { snapshot, candles };
}

export async function deliverPhonePush(
  body: PhonePush,
  deps: { env?: PhonePushEnv; fetchImpl?: typeof fetch; log?: (context: string, err: unknown) => void } = {},
): Promise<{ ok: boolean; skipped?: boolean }> {
  const target = phoneChartsTarget(deps.env ?? process.env);
  if (!target) return { ok: true, skipped: true };
  const fetchImpl = deps.fetchImpl ?? fetch;
  const log = deps.log ?? logError;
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
      log("phone_charts_push", new Error(`status ${response.status}`));
      return { ok: false };
    }
    return { ok: true };
  } catch (error) {
    log("phone_charts_push", error instanceof Error ? new Error(error.message) : new Error("network"));
    return { ok: false };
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
