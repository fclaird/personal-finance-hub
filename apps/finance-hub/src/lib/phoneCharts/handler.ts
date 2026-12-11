import type { ChartCandle } from "@/lib/charts/types";

import { bearerMatches } from "@/lib/phoneCharts/auth";
import { chooseCandleSource } from "@/lib/phoneCharts/freshness";
import { parsePhonePush } from "@/lib/phoneCharts/parsePush";
import { isPhoneInterval, phoneSymbol, type PhoneInterval, type PhonePush, type PhoneSeries } from "@/lib/phoneCharts/protocol";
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
};

const MANIFEST = "manifest";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function candleKey(id: string, symbol: string, interval: PhoneInterval): string {
  return `c:${id}:${symbol}:${interval}`;
}

function yahooKey(symbol: string, interval: PhoneInterval): string {
  return `yahoo:${symbol}:${interval}`;
}

async function readManifest(kv: PhoneKv): Promise<{ id: string; asOf: string } | null> {
  const raw = await kv.get(MANIFEST);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { id?: unknown; asOf?: unknown };
    if (typeof parsed.id !== "string" || typeof parsed.asOf !== "string") return null;
    return { id: parsed.id, asOf: parsed.asOf };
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
 * Writes candle keys first and the manifest last.
 * A failed push never replaces the manifest, so the previous snapshot stays.
 */
export async function storePhonePush(kv: PhoneKv, push: PhonePush): Promise<void> {
  const id = crypto.randomUUID();
  for (const [symbol, series] of Object.entries(push.candles)) {
    for (const [interval, slot] of Object.entries(series ?? {})) {
      if (!slot || !isPhoneInterval(interval)) continue;
      await kv.put(candleKey(id, symbol, interval), JSON.stringify(slot));
    }
  }
  await kv.put(`snap:${id}`, JSON.stringify(push.snapshot));
  await kv.put(MANIFEST, JSON.stringify({ id, asOf: push.snapshot.asOf }));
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
    } catch {
      return json({ ok: false, error: "store_failed" }, 500);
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
    const manifest = await readManifest(env.PHONE);
    if (!manifest) return json({ ok: true, snapshot: null });
    const raw = await env.PHONE.get(`snap:${manifest.id}`);
    if (!raw) return json({ ok: true, snapshot: null });
    try {
      return json({ ok: true, snapshot: JSON.parse(raw) as unknown });
    } catch {
      return json({ ok: true, snapshot: null });
    }
  }

  if (path === "/api/candles") {
    if (request.method !== "GET") return json({ ok: false, error: "method" }, 405);
    const symbol = phoneSymbol(url.searchParams.get("symbol") ?? "");
    const intervalRaw = url.searchParams.get("interval") ?? "";
    if (!symbol || !isPhoneInterval(intervalRaw)) return json({ ok: false, error: "bad_query" }, 400);
    const interval = intervalRaw;
    const now = deps.now?.() ?? Date.now();
    const manifest = await readManifest(env.PHONE);
    const bridge = manifest ? await readSeries(await env.PHONE.get(candleKey(manifest.id, symbol, interval))) : null;
    const yahoo = await readSeries(await env.PHONE.get(yahooKey(symbol, interval)));
    const choice = chooseCandleSource({ interval, now, bridge, yahoo, pushedAt: manifest?.asOf ?? null });
    if (!choice.fetchYahoo) {
      return json({ ok: true, source: choice.source, asOf: choice.asOf, bars: choice.bars });
    }
    const fetchYahoo = deps.fetchYahoo ?? ((next: string, nextInterval: PhoneInterval) => fetchYahooCandles(next, nextInterval));
    try {
      const bars = await fetchYahoo(symbol, interval);
      if (bars && bars.length > 0) {
        const asOf = new Date(now).toISOString();
        await env.PHONE.put(yahooKey(symbol, interval), JSON.stringify({ asOf, bars }));
        return json({ ok: true, source: "yahoo", asOf, bars });
      }
    } catch {
      // Fall through to a stale Bridge series when Yahoo is down.
    }
    if (bridge && bridge.bars.length > 0) {
      return json({ ok: true, source: "bridge", asOf: bridge.asOf, bars: bridge.bars });
    }
    return json({ ok: false, error: "no_candles" }, 404);
  }

  return json({ ok: false, error: "not_found" }, 404);
}
