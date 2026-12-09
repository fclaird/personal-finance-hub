import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bearerMatches } from "@/lib/phoneCharts/auth";
import { handlePhoneApi, type PhoneKv } from "@/lib/phoneCharts/handler";
import type { PhonePush } from "@/lib/phoneCharts/protocol";
import { deliverPhonePush } from "@/lib/phoneCharts/push";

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
          bars: [{ time: 1_700_000_000, open: 10, high: 11, low: 9, close: 10.5, volume: 100 }],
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
    assert.equal(kv.map.has("manifest"), false);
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
        return [{ time: 1_700_000_300, open: 3, high: 4, low: 2, close: 3.5, volume: 8 }];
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

    const failed = await deliverPhonePush(body, {
      env: { PHONE_CHARTS_URL: "https://charts.pages.dev", PHONE_CHARTS_TOKEN: TOKEN },
      fetchImpl: async () => {
        throw new Error("down");
      },
    });
    assert.equal(failed.ok, false);
  });
});
