import { alignedIntradayCandles } from "@/lib/charts/intradayAlign";
import type { ChartCandle } from "@/lib/charts/types";

import { bearerMatches } from "@/lib/phoneCharts/auth";
import {
  briefCacheFresh,
  briefKvNeedsWrite,
  emptyPhoneBrief,
  fetchYahooBrief,
  type PhoneBrief,
} from "@/lib/phoneCharts/brief";
import { decodeBundle, encodeBundle, PHONE_BUNDLE_KEY } from "@/lib/phoneCharts/bundle";
import { chooseCandleSource, yahooKvNeedsWrite } from "@/lib/phoneCharts/freshness";
import { parsePhonePush } from "@/lib/phoneCharts/parsePush";
import {
  BRIEF_CACHE_MS,
  BRIEF_KV_WRITE_MS,
  isPhoneInterval,
  phoneSymbol,
  type PhoneInterval,
  type PhonePush,
  type PhoneSeries,
} from "@/lib/phoneCharts/protocol";
import { acceptSyncRequest, clearSyncRequest, readSyncState, SYNC_REQUEST_KEY } from "@/lib/phoneCharts/syncRequest";
import { fetchYahooCandles } from "@/lib/phoneCharts/yahoo";

export type PhoneKv = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
};

export type PhoneEnv = {
  PHONE: PhoneKv;
  PHONE_CHARTS_TOKEN?: string;
};

export type PhoneDeps = {
  now?: () => number;
  fetchYahoo?: (symbol: string, interval: PhoneInterval) => Promise<ChartCandle[] | null>;
  fetchBrief?: (symbol: string) => Promise<PhoneBrief | null>;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function yahooKey(symbol: string, interval: PhoneInterval): string {
  return `yahoo:${symbol}:${interval}`;
}

function briefKey(symbol: string): string {
  return `brief:${symbol}`;
}

function isKv429(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const row = error as { status?: number; message?: string };
  if (row.status === 429) return true;
  return typeof row.message === "string" && row.message.includes("429");
}

type BundleCache = { raw: string; bundle: PhonePush };
let bundleCache: BundleCache | null = null;

type BriefCache = { at: number; brief: PhoneBrief };
const briefMemory = new Map<string, BriefCache>();

/** Test hook. Production isolates keep the cache for the life of the isolate. */
export function resetBundleCache(): void {
  bundleCache = null;
}

/** Test hook. Production isolates keep brief reads in memory for five minutes. */
export function resetBriefCache(): void {
  briefMemory.clear();
}

async function loadBundle(kv: PhoneKv): Promise<PhonePush | null> {
  const raw = await kv.get(PHONE_BUNDLE_KEY);
  if (!raw) {
    bundleCache = null;
    return null;
  }
  if (bundleCache && bundleCache.raw === raw) return bundleCache.bundle;
  const bundle = await decodeBundle(raw);
  bundleCache = { raw, bundle };
  return bundle;
}

function parseBrief(raw: string | null): PhoneBrief | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PhoneBrief;
    if (!parsed || parsed.ok !== true || typeof parsed.symbol !== "string" || typeof parsed.asOf !== "string") return null;
    if (!Array.isArray(parsed.news)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function readSeries(raw: string | null): Promise<PhoneSeries | null> {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PhoneSeries;
    if (!parsed || typeof parsed.asOf !== "string" || !Array.isArray(parsed.bars)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * One KV put. A failed write leaves the previous bundle in place.
 */
export async function storePhonePush(kv: PhoneKv, push: PhonePush): Promise<void> {
  const encoded = await encodeBundle(push);
  try {
    await kv.put(PHONE_BUNDLE_KEY, encoded);
  } catch (error) {
    if (isKv429(error)) {
      console.error("phone_charts_kv_429");
      throw Object.assign(new Error("kv 429"), { status: 429 });
    }
    throw error;
  }
  bundleCache = { raw: encoded, bundle: push };
}

export async function handlePhoneApi(request: Request, env: PhoneEnv, deps: PhoneDeps = {}): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, "") || "/";

  if (path === "/api/push") {
    if (request.method !== "POST") return json({ ok: false, error: "method" }, 405);
    if (!bearerMatches(request.headers.get("authorization"), env.PHONE_CHARTS_TOKEN)) {
      return json({ ok: false, error: "unauthorized" }, 401);
    }
    let text: string;
    try {
      text = await request.text();
    } catch {
      return json({ ok: false, error: "bad_push" }, 400);
    }
    if (text.length > 8_000_000) return json({ ok: false, error: "too_large" }, 413);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      return json({ ok: false, error: "bad_push" }, 400);
    }
    const push = parsePhonePush(parsed);
    if (!push) return json({ ok: false, error: "bad_push" }, 400);
    try {
      await storePhonePush(env.PHONE, push);
    } catch (error) {
      const status = isKv429(error) ? 429 : (error as { status?: number }).status === 413 ? 413 : 500;
      if (status === 429) console.error("phone_charts_kv_429");
      return json({ ok: false, error: status === 429 ? "kv_429" : status === 413 ? "too_large" : "store_failed" }, status);
    }
    return json({ ok: true });
  }

  if (path === "/api/sync-request") {
    if (request.method !== "POST") return json({ ok: false, error: "method" }, 405);
    const now = deps.now?.() ?? Date.now();
    const state = readSyncState(await env.PHONE.get(SYNC_REQUEST_KEY));
    const next = acceptSyncRequest(state, now);
    if (next.accepted && next.state !== state) await env.PHONE.put(SYNC_REQUEST_KEY, JSON.stringify(next.state));
    return json({ ok: true, accepted: next.accepted, requestedAt: next.state.requestedAt });
  }

  if (path === "/api/push/sync-request") {
    if (!bearerMatches(request.headers.get("authorization"), env.PHONE_CHARTS_TOKEN)) {
      return json({ ok: false, error: "unauthorized" }, 401);
    }
    const state = readSyncState(await env.PHONE.get(SYNC_REQUEST_KEY));
    if (request.method === "GET") return json({ ok: true, requestedAt: state.requestedAt });
    if (request.method === "DELETE") {
      const cleared = clearSyncRequest(state);
      await env.PHONE.put(SYNC_REQUEST_KEY, JSON.stringify(cleared));
      return json({ ok: true, requestedAt: null });
    }
    return json({ ok: false, error: "method" }, 405);
  }

  if (path === "/api/snapshot") {
    if (request.method !== "GET") return json({ ok: false, error: "method" }, 405);
    const bundle = await loadBundle(env.PHONE);
    if (!bundle) return json({ ok: true, snapshot: null });
    return json({
      ok: true,
      snapshot: bundle.snapshot,
      drawings: bundle.drawings ?? {},
      ...(bundle.ma ? { ma: bundle.ma } : {}),
      ...(bundle.ichimoku ? { ichimoku: bundle.ichimoku } : {}),
      ...(bundle.performance ? { performance: bundle.performance } : {}),
      ...(bundle.alerts ? { alerts: bundle.alerts } : {}),
    });
  }

  if (path === "/api/brief") {
    if (request.method !== "GET") return json({ ok: false, error: "method" }, 405);
    const symbol = phoneSymbol(url.searchParams.get("symbol") ?? "");
    if (!symbol) return json({ ok: false, error: "bad_query" }, 400);
    const now = deps.now?.() ?? Date.now();
    const memory = briefMemory.get(symbol);
    if (memory && briefCacheFresh(memory.brief.asOf, now, BRIEF_CACHE_MS) && now - memory.at < BRIEF_CACHE_MS) {
      return json(memory.brief);
    }
    const cached = parseBrief(await env.PHONE.get(briefKey(symbol)));
    if (cached && briefCacheFresh(cached.asOf, now, BRIEF_CACHE_MS)) {
      briefMemory.set(symbol, { at: now, brief: cached });
      return json(cached);
    }
    const fetchBrief = deps.fetchBrief ?? ((next: string) => fetchYahooBrief(next, fetch, () => now));
    let fetched: PhoneBrief | null = null;
    try {
      fetched = await fetchBrief(symbol);
    } catch {
      fetched = null;
    }
    if (fetched && fetched.ok === true) {
      const brief: PhoneBrief = { ...emptyPhoneBrief(symbol, fetched.asOf || new Date(now).toISOString()), ...fetched, symbol, ok: true };
      briefMemory.set(symbol, { at: now, brief });
      if (briefKvNeedsWrite(cached?.asOf, now, BRIEF_KV_WRITE_MS)) {
        try {
          await env.PHONE.put(briefKey(symbol), JSON.stringify(brief));
        } catch (error) {
          if (isKv429(error)) console.error("phone_charts_kv_429");
        }
      }
      return json(brief);
    }
    if (cached) {
      briefMemory.set(symbol, { at: now, brief: cached });
      return json(cached);
    }
    const empty = emptyPhoneBrief(symbol, new Date(now).toISOString());
    briefMemory.set(symbol, { at: now, brief: empty });
    return json(empty);
  }

  if (path === "/api/candles") {
    // Bars are the Bridge bundle or the Yahoo series. The live quote is not written onto the last bar.
    if (request.method !== "GET") return json({ ok: false, error: "method" }, 405);
    const symbol = phoneSymbol(url.searchParams.get("symbol") ?? "");
    const intervalRaw = url.searchParams.get("interval") ?? "";
    if (!symbol || !isPhoneInterval(intervalRaw)) return json({ ok: false, error: "bad_query" }, 400);
    const interval = intervalRaw;
    const now = deps.now?.() ?? Date.now();
    const bundle = await loadBundle(env.PHONE);
    const bridge = bundle?.candles[symbol]?.[interval] ?? null;
    const yahoo = await readSeries(await env.PHONE.get(yahooKey(symbol, interval)));
    const choice = chooseCandleSource({ interval, now, bridge, yahoo, pushedAt: bundle?.snapshot.asOf ?? null });
    if (!choice.fetchYahoo) {
      const bars = alignedIntradayCandles(choice.bars, interval);
      if (bars.length > 0) return json({ ok: true, source: choice.source, asOf: choice.asOf, bars });
    }
    const fetchYahoo = deps.fetchYahoo ?? ((next: string, nextInterval: PhoneInterval) => fetchYahooCandles(next, nextInterval));
    try {
      const fetched = await fetchYahoo(symbol, interval);
      const bars = alignedIntradayCandles(fetched ?? [], interval);
      if (bars.length > 0) {
        const asOf = new Date(now).toISOString();
        if (yahooKvNeedsWrite(yahoo, now)) {
          await env.PHONE.put(yahooKey(symbol, interval), JSON.stringify({ asOf, bars }));
        }
        return json({ ok: true, source: "yahoo", asOf, bars });
      }
    } catch {
      // Fall through to a stale Bridge series when Yahoo is down.
    }
    if (bridge && bridge.bars.length > 0) {
      const bars = alignedIntradayCandles(bridge.bars, interval);
      if (bars.length > 0) return json({ ok: true, source: "bridge", asOf: bridge.asOf, bars });
    }
    return json({ ok: false, error: "no_candles" }, 404);
  }

  return json({ ok: false, error: "not_found" }, 404);
}
