import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bearerMatches } from "@/lib/phoneCharts/auth";
import { handlePhoneApi, type PhoneKv } from "@/lib/phoneCharts/handler";
import type { PhonePush } from "@/lib/phoneCharts/protocol";
import { deliverPhonePush } from "@/lib/phoneCharts/push";
import { pollPhoneSyncRequest } from "@/lib/phoneCharts/syncPoll";

const TOKEN = "test-token";
const NOW = Date.parse("2026-12-09T15:00:00.000Z");

function memoryKv(): PhoneKv & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: async (key) => map.get(key) ?? null,
    put: async (key, value) => {
      map.set(key, value);
    },
  };
}

function pushBody(asOf = "2026-12-09T15:00:00.000Z"): PhonePush {
  return {
    snapshot: {
      asOf,
      book: [{ symbol: "TSLA", bucket: ">15%", lines: [{ price: 250, right: "C", side: "short" }] }],
      watchlist: ["AMD"],
    },
    candles: {
      TSLA: {
        "5m": {
          asOf,
          bars: [{ time: 1_699_999_800, open: 10, high: 11, low: 9, close: 10.5, volume: 100 }],
        },
      },
    },
  };
}

function envFor(kv: PhoneKv, token: string | undefined = TOKEN) {
  return { PHONE: kv, PHONE_CHARTS_TOKEN: token };
}

describe("phone worker auth", () => {
  it("rejects a missing or wrong bearer and accepts an exact match", () => {
    assert.equal(bearerMatches(null, TOKEN), false);
    assert.equal(bearerMatches("Bearer", TOKEN), false);
    assert.equal(bearerMatches("Bearer wrong-token", TOKEN), false);
    assert.equal(bearerMatches(`Bearer ${TOKEN}`, undefined), false);
    assert.equal(bearerMatches(`Bearer ${TOKEN}`, TOKEN), true);
  });

  it("rejects a push with no token or a bad token and leaves the snapshot empty", async () => {
    const kv = memoryKv();
    const body = JSON.stringify(pushBody());
    const missing = await handlePhoneApi(new Request("https://charts.pages.dev/api/push", { method: "POST", body }), envFor(kv));
    assert.equal(missing.status, 401);
    const bad = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", body, headers: { authorization: "Bearer nope" } }),
      envFor(kv),
    );
    assert.equal(bad.status, 401);
    const unset = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", body, headers: { authorization: `Bearer ${TOKEN}` } }),
      { PHONE: kv },
    );
    assert.equal(unset.status, 401);
    assert.equal(kv.map.has("bundle"), false);
    const snapshot = await handlePhoneApi(new Request("https://charts.pages.dev/api/snapshot"), envFor(kv));
    assert.deepEqual(await snapshot.json(), { ok: true, snapshot: null });
  });

  it("stores a valid push and refuses a later push that carries a quantity", async () => {
    const kv = memoryKv();
    const headers = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
    const ok = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", headers, body: JSON.stringify(pushBody()) }),
      envFor(kv),
    );
    assert.equal(ok.status, 200);
    const first = await (await handlePhoneApi(new Request("https://charts.pages.dev/api/snapshot"), envFor(kv))).json();
    assert.equal(first.snapshot.book[0].symbol, "TSLA");

    const leaked = pushBody("2026-12-09T16:00:00.000Z") as PhonePush & { snapshot: { quantity?: number } };
    leaked.snapshot.book[0] = { ...leaked.snapshot.book[0]!, lines: leaked.snapshot.book[0]!.lines };
    (leaked.snapshot as { quantity?: number }).quantity = 17;
    const rejected = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", headers, body: JSON.stringify(leaked) }),
      envFor(kv),
    );
    assert.equal(rejected.status, 400);
    const still = await (await handlePhoneApi(new Request("https://charts.pages.dev/api/snapshot"), envFor(kv))).json();
    assert.equal(still.snapshot.asOf, "2026-12-09T15:00:00.000Z");
    assert.equal(JSON.stringify(still).includes("quantity"), false);
  });

  it("round-trips compact Book pattern alerts on the snapshot without extra keys", async () => {
    const kv = memoryKv();
    const headers = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
    const body: PhonePush = {
      ...pushBody(),
      alerts: [
        {
          patternId: "TSLA|1d|cup-handle:10:80",
          symbol: "TSLA",
          interval: "1d",
          kind: "cup-handle",
          formation: "Cup & Handle",
          status: "forming",
          direction: "bullish",
          breakout: 250,
          target: 280,
          targetPct: 12,
          invalidation: 230,
        },
      ],
    };
    const ok = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", headers, body: JSON.stringify(body) }),
      envFor(kv),
    );
    assert.equal(ok.status, 200);
    const snapshot = await (await handlePhoneApi(new Request("https://charts.pages.dev/api/snapshot"), envFor(kv))).json();
    assert.equal(snapshot.alerts[0].symbol, "TSLA");
    assert.equal(snapshot.alerts[0].targetPct, 12);
    assert.equal(JSON.stringify(snapshot).includes("quantity"), false);
    assert.equal(JSON.stringify(snapshot).includes("account"), false);
  });
});

describe("phone stale fallback", () => {
  it("serves pushed candles, then Yahoo once the series is stale, and caches that Yahoo read", async () => {
    const kv = memoryKv();
    const headers = { authorization: `Bearer ${TOKEN}` };
    await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", headers, body: JSON.stringify(pushBody(new Date(NOW).toISOString())) }),
      envFor(kv),
    );
    let yahooCalls = 0;
    const deps = {
      now: () => NOW,
      fetchYahoo: async () => {
        yahooCalls += 1;
        return [{ time: 1_700_000_100, open: 3, high: 4, low: 2, close: 3.5, volume: 8 }];
      },
    };
    const fresh = await handlePhoneApi(new Request("https://charts.pages.dev/api/candles?symbol=TSLA&interval=5m"), envFor(kv), deps);
    const freshBody = await fresh.json();
    assert.equal(freshBody.source, "bridge");
    assert.equal(freshBody.bars[0].close, 10.5);
    assert.equal(yahooCalls, 0);

    const staleNow = NOW + 20 * 60_000;
    const stale = await handlePhoneApi(new Request("https://charts.pages.dev/api/candles?symbol=TSLA&interval=5m"), envFor(kv), {
      ...deps,
      now: () => staleNow,
    });
    const staleBody = await stale.json();
    assert.equal(staleBody.source, "yahoo");
    assert.equal(staleBody.bars[0].close, 3.5);
    assert.equal(yahooCalls, 1);

    const cached = await handlePhoneApi(new Request("https://charts.pages.dev/api/candles?symbol=TSLA&interval=5m"), envFor(kv), {
      ...deps,
      now: () => staleNow + 30_000,
    });
    const cachedBody = await cached.json();
    assert.equal(cachedBody.source, "yahoo");
    assert.equal(yahooCalls, 1);
    assert.equal(cachedBody.bars[0].close, 3.5);
  });

  it("does not rewrite a Yahoo KV value that is younger than six hours", async () => {
    const kv = memoryKv();
    let writes = 0;
    const counting = {
      get: kv.get,
      put: async (key: string, value: string) => {
        if (key.startsWith("yahoo:")) writes += 1;
        await kv.put(key, value);
      },
    };
    const headers = { authorization: `Bearer ${TOKEN}` };
    const pushedAt = new Date(NOW).toISOString();
    await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", headers, body: JSON.stringify(pushBody(pushedAt)) }),
      { PHONE: counting, PHONE_CHARTS_TOKEN: TOKEN },
    );
    const fetchYahoo = async () => [{ time: 1_700_000_100, open: 3, high: 4, low: 2, close: 3.5, volume: 8 }];
    const firstNow = NOW + 20 * 60_000;
    await handlePhoneApi(new Request("https://charts.pages.dev/api/candles?symbol=TSLA&interval=5m"), { PHONE: counting, PHONE_CHARTS_TOKEN: TOKEN }, {
      now: () => firstNow,
      fetchYahoo,
    });
    assert.equal(writes, 1);
    await handlePhoneApi(new Request("https://charts.pages.dev/api/candles?symbol=TSLA&interval=5m"), { PHONE: counting, PHONE_CHARTS_TOKEN: TOKEN }, {
      now: () => firstNow + 2 * 60 * 60 * 1000,
      fetchYahoo,
    });
    assert.equal(writes, 1);
    await handlePhoneApi(new Request("https://charts.pages.dev/api/candles?symbol=TSLA&interval=5m"), { PHONE: counting, PHONE_CHARTS_TOKEN: TOKEN }, {
      now: () => firstNow + 7 * 60 * 60 * 1000,
      fetchYahoo,
    });
    assert.equal(writes, 2);
  });

  it("serves a cached Yahoo series without off-grid quote points and stores a clean fetch", async () => {
    const kv = memoryKv();
    const hour = Date.parse("2026-12-16T22:00:00.000Z") / 1000;
    const extended = Date.parse("2026-12-16T13:00:00.000Z") / 1000;
    const quote = Date.parse("2026-12-16T22:24:09.000Z") / 1000;
    const now = Date.parse("2026-12-16T22:24:20.000Z");
    const bar = (time: number, close: number, volume: number) => ({ time, open: close, high: close, low: close, close, volume });
    kv.map.set(
      "yahoo:SPCX:60m",
      JSON.stringify({
        asOf: new Date(now).toISOString(),
        bars: [bar(extended, 140, 0), bar(hour, 148.2, 10), bar(quote, 150.21, 0)],
      }),
    );
    let fetches = 0;
    const cached = await handlePhoneApi(new Request("https://charts.pages.dev/api/candles?symbol=SPCX&interval=60m"), envFor(kv), {
      now: () => now,
      fetchYahoo: async () => {
        fetches += 1;
        return null;
      },
    });
    const cachedBody = await cached.json();
    assert.equal(cachedBody.source, "yahoo");
    assert.equal(fetches, 0);
    assert.deepEqual(
      cachedBody.bars.map((row: { time: number }) => row.time),
      [extended, hour],
    );
    assert.equal(cachedBody.bars[0].volume, 0);

    const freshNow = now + 2 * 60_000;
    const five = Date.parse("2026-12-16T15:30:00.000Z") / 1000;
    const fiveQuote = Date.parse("2026-12-16T15:33:07.000Z") / 1000;
    const fetched = await handlePhoneApi(new Request("https://charts.pages.dev/api/candles?symbol=QQQ&interval=5m"), envFor(kv), {
      now: () => freshNow,
      fetchYahoo: async () => [bar(five, 500, 0), bar(fiveQuote, 501, 0)],
    });
    const fetchedBody = await fetched.json();
    assert.equal(fetchedBody.source, "yahoo");
    assert.deepEqual(
      fetchedBody.bars.map((row: { time: number }) => row.time),
      [five],
    );
    const stored = JSON.parse(kv.map.get("yahoo:QQQ:5m") ?? "{}") as { bars: Array<{ time: number }> };
    assert.deepEqual(
      stored.bars.map((row) => row.time),
      [five],
    );
  });
});

describe("phone candles stay on the bundle", () => {
  it("serves the bundle bars and does not paint the quote onto the last candle", async () => {
    const kv = memoryKv();
    const five = Date.parse("2026-12-16T22:45:00.000Z") / 1000;
    const stray = Date.parse("2026-12-16T22:49:07.000Z") / 1000;
    const now = Date.parse("2026-12-16T22:49:00.000Z");
    const bar = { time: five, open: 147.1544, high: 147.3, low: 147.15, close: 147.15, volume: 10 };
    const headers = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
    const push: PhonePush = {
      snapshot: {
        asOf: new Date(now).toISOString(),
        book: [{ symbol: "SPCX", bucket: ">15%", lines: [] }],
        watchlist: [],
        quotes: {
          SPCX: {
            mark: 147.2,
            last: 147.09,
            close: 149.25,
            change: -2.05,
            changePercent: -0.0137,
            extendedPrice: 150.21,
            extendedPriceTime: "2026-12-16T21:12:00.000Z",
            updatedAt: new Date(now).toISOString(),
          },
        },
      },
      candles: {
        SPCX: {
          "5m": {
            asOf: new Date(five * 1000).toISOString(),
            bars: [bar, { time: stray, open: 150.21, high: 150.21, low: 150.21, close: 150.21, volume: 0 }],
          },
        },
      },
    };
    const stored = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", headers, body: JSON.stringify(push) }),
      envFor(kv),
    );
    assert.equal(stored.status, 200);
    let yahoo = 0;
    const response = await handlePhoneApi(new Request("https://charts.pages.dev/api/candles?symbol=SPCX&interval=5m"), envFor(kv), {
      now: () => now,
      fetchYahoo: async () => {
        yahoo += 1;
        return null;
      },
    });
    const body = await response.json();
    assert.equal(body.source, "bridge");
    assert.equal(yahoo, 0);
    assert.equal(body.bars.length, 1);
    assert.equal(body.bars[0].time, five);
    assert.equal(body.bars[0].open, 147.1544);
    assert.equal(body.bars[0].high, 147.3);
    assert.equal(body.bars[0].low, 147.15);
    assert.equal(body.bars[0].close, 147.15);
  });
});

describe("phone push delivery", () => {
  it("skips when the url or token is unset and does not throw when the request fails", async () => {
    let called = false;
    const body = pushBody();
    const skipped = await deliverPhonePush(body, {
      env: { PHONE_CHARTS_URL: "", PHONE_CHARTS_TOKEN: "" },
      fetchImpl: async () => {
        called = true;
        return new Response(null, { status: 200 });
      },
    });
    assert.equal(skipped.skipped, true);
    assert.equal(called, false);

    const notes: string[] = [];
    const failed = await deliverPhonePush(body, {
      env: { PHONE_CHARTS_URL: "https://charts.pages.dev", PHONE_CHARTS_TOKEN: "super-secret-token" },
      fetchImpl: async () => new Response(null, { status: 503 }),
      log: (_context, err) => notes.push(err instanceof Error ? err.message : String(err)),
    });
    assert.equal(failed.ok, false);
    assert.match(notes[0] ?? "", /status 503/);
    assert.equal((notes[0] ?? "").includes("super-secret-token"), false);

    notes.length = 0;
    const thrown = await deliverPhonePush(body, {
      env: { PHONE_CHARTS_URL: "https://charts.pages.dev", PHONE_CHARTS_TOKEN: "super-secret-token" },
      fetchImpl: async () => {
        throw new Error("down");
      },
      log: (_context, err) => notes.push(err instanceof Error ? err.message : String(err)),
    });
    assert.equal(thrown.ok, false);
    assert.equal(notes[0], "down");
    assert.equal(notes[0]?.includes("super-secret-token"), false);

    const limited: string[] = [];
    const lines: string[] = [];
    const tooMany = await deliverPhonePush(body, {
      env: { PHONE_CHARTS_URL: "https://charts.pages.dev", PHONE_CHARTS_TOKEN: "super-secret-token" },
      fetchImpl: async () => new Response(null, { status: 429 }),
      log: (_context, err) => limited.push(err instanceof Error ? err.message : String(err)),
      logLine: (message) => lines.push(message),
    });
    assert.equal(tooMany.ok, false);
    assert.equal(limited[0], "status 429");
    assert.match(lines[0] ?? "", /bytes=\d+ outcome=http_429/);
    assert.equal(`${limited.join(" ")} ${lines.join(" ")}`.includes("super-secret-token"), false);
  });
});

describe("phone sync request", () => {
  it("queues a request without a bearer, and the Mac poll needs the token", async () => {
    const kv = memoryKv();
    const now = Date.parse("2026-12-11T16:47:00.000Z");
    const queued = await handlePhoneApi(new Request("https://charts.pages.dev/api/sync-request", { method: "POST" }), envFor(kv), {
      now: () => now,
    });
    assert.equal(queued.status, 200);
    assert.equal((await queued.json()).accepted, true);

    const missing = await handlePhoneApi(new Request("https://charts.pages.dev/api/push/sync-request"), envFor(kv));
    assert.equal(missing.status, 401);
    const bad = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push/sync-request", { headers: { authorization: "Bearer nope" } }),
      envFor(kv),
    );
    assert.equal(bad.status, 401);

    const seen = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push/sync-request", { headers: { authorization: `Bearer ${TOKEN}` } }),
      envFor(kv),
    );
    assert.equal((await seen.json()).requestedAt, new Date(now).toISOString());

    const again = await handlePhoneApi(new Request("https://charts.pages.dev/api/sync-request", { method: "POST" }), envFor(kv), {
      now: () => now + 30_000,
    });
    assert.equal((await again.json()).accepted, true);
    assert.equal(kv.map.get("sync-request")?.includes(new Date(now).toISOString()), true);
  });

  it("runs one Schwab sync for a pending flag, clears it, and survives a disconnected broker", async () => {
    const kv = memoryKv();
    const env = envFor(kv);
    await handlePhoneApi(new Request("https://charts.pages.dev/api/sync-request", { method: "POST" }), env, {
      now: () => Date.parse("2026-12-11T16:41:00.000Z"),
    });
    let syncs = 0;
    const notes: string[] = [];
    async function fetchImpl(input: RequestInfo | URL, init?: RequestInit) {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      return handlePhoneApi(new Request(url, { method: init?.method ?? "GET", headers }), env);
    }
    const first = await pollPhoneSyncRequest({
      env: { PHONE_CHARTS_URL: "https://charts.pages.dev", PHONE_CHARTS_TOKEN: TOKEN },
      fetchImpl,
      sync: async () => {
        syncs += 1;
        return { ok: false, error: "schwab disconnected" };
      },
      log: (_context, err) => notes.push(err instanceof Error ? err.message : String(err)),
    });
    assert.equal(first.ran, true);
    assert.equal(syncs, 1);
    assert.match(notes.join(" "), /schwab disconnected/);
    assert.equal(notes.join(" ").includes(TOKEN), false);
    const after = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push/sync-request", { headers: { authorization: `Bearer ${TOKEN}` } }),
      env,
    );
    assert.equal((await after.json()).requestedAt, null);

    const cooled = await handlePhoneApi(new Request("https://charts.pages.dev/api/sync-request", { method: "POST" }), env, {
      now: () => Date.parse("2026-12-11T16:42:00.000Z"),
    });
    assert.equal((await cooled.json()).accepted, false);
    const second = await pollPhoneSyncRequest({
      env: { PHONE_CHARTS_URL: "https://charts.pages.dev", PHONE_CHARTS_TOKEN: TOKEN },
      fetchImpl,
      sync: async () => {
        syncs += 1;
        return { ok: true };
      },
    });
    assert.equal(second.ran, false);
    assert.equal(syncs, 1);
  });

  it("serves daily bars at their data time when the push is newer", async () => {
    const kv = memoryKv();
    const headers = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
    const pushedAt = "2026-12-11T16:41:00.000Z";
    const dataAsOf = "2026-12-10T21:00:00.000Z";
    const body = pushBody(pushedAt);
    body.candles = {
      PLTR: {
        "1d": {
          asOf: dataAsOf,
          bars: [{ time: "2026-12-10", open: 170, high: 190, low: 160, close: 179, volume: 1000 }],
        },
      },
    };
    const stored = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", headers, body: JSON.stringify(body) }),
      envFor(kv),
    );
    assert.equal(stored.status, 200);
    let yahooCalls = 0;
    const response = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/candles?symbol=PLTR&interval=1d"),
      envFor(kv),
      {
        now: () => Date.parse("2026-12-11T16:47:00.000Z"),
        fetchYahoo: async () => {
          yahooCalls += 1;
          return [{ time: "2026-12-11", open: 1, high: 1, low: 1, close: 1, volume: 1 }];
        },
      },
    );
    const payload = await response.json();
    assert.equal(payload.source, "bridge");
    assert.equal(payload.asOf, dataAsOf);
    assert.notEqual(payload.asOf, pushedAt);
    assert.equal(payload.bars[0].close, 179);
    assert.equal(yahooCalls, 0);
  });

  it("asks Yahoo when a recent push still carries a ten-day-old daily series", async () => {
    const kv = memoryKv();
    const headers = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
    const body = pushBody("2026-12-11T16:41:00.000Z");
    body.candles = {
      PLTR: {
        "1d": {
          asOf: "2026-12-01T21:00:00.000Z",
          bars: [{ time: "2026-12-01", open: 170, high: 190, low: 160, close: 179, volume: 1000 }],
        },
      },
    };
    await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", headers, body: JSON.stringify(body) }),
      envFor(kv),
    );
    let yahooCalls = 0;
    const response = await handlePhoneApi(new Request("https://charts.pages.dev/api/candles?symbol=PLTR&interval=1d"), envFor(kv), {
      now: () => Date.parse("2026-12-11T16:47:00.000Z"),
      fetchYahoo: async () => {
        yahooCalls += 1;
        return [{ time: "2026-12-11", open: 1, high: 1, low: 1, close: 180, volume: 1 }];
      },
    });
    const payload = await response.json();
    assert.equal(payload.source, "yahoo");
    assert.equal(payload.bars[0].close, 180);
    assert.equal(yahooCalls, 1);
  });
});
