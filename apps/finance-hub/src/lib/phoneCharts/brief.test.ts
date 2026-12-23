import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { briefFromYahooPayloads, emptyPhoneBrief, fetchYahooBrief, resetYahooBriefSession, type PhoneBrief } from "@/lib/phoneCharts/brief";
import { handlePhoneApi, resetBriefCache, resetBundleCache, type PhoneKv } from "@/lib/phoneCharts/handler";
import type { PhonePush } from "@/lib/phoneCharts/protocol";

const NOW = Date.parse("2026-12-09T15:00:00.000Z");

function memoryKv(): PhoneKv & { map: Map<string, string>; writes: string[] } {
  const map = new Map<string, string>();
  const writes: string[] = [];
  return {
    map,
    writes,
    get: async (key) => map.get(key) ?? null,
    put: async (key, value) => {
      writes.push(key);
      map.set(key, value);
    },
  };
}

function sampleBrief(symbol = "TSLA", asOf = new Date(NOW).toISOString()): PhoneBrief {
  return {
    ...emptyPhoneBrief(symbol, asOf),
    name: "Tesla, Inc.",
    sector: "Consumer Cyclical",
    industry: "Auto Manufacturers",
    summary: "Tesla designs electric vehicles.",
    fiftyTwoWeekLow: 180,
    fiftyTwoWeekHigh: 320,
    marketCap: 800_000_000_000,
    forwardPe: 70.2,
    nextEarningsDate: "2027-01-28",
    news: [
      {
        title: "Tesla headline",
        publisher: "Reuters",
        link: "https://example.com/tesla",
        publishedAt: "2026-12-09T14:00:00.000Z",
      },
    ],
  };
}

describe("phone brief endpoint", () => {
  it("rejects a missing or invalid symbol", async () => {
    resetBriefCache();
    const kv = memoryKv();
    const missing = await handlePhoneApi(new Request("https://charts.pages.dev/api/brief"), { PHONE: kv });
    assert.equal(missing.status, 400);
    const bad = await handlePhoneApi(new Request("https://charts.pages.dev/api/brief?symbol=$$$"), { PHONE: kv });
    assert.equal(bad.status, 400);
  });

  it("returns injected Yahoo fields and does not hit the network", async () => {
    resetBriefCache();
    resetBundleCache();
    const kv = memoryKv();
    let calls = 0;
    const response = await handlePhoneApi(new Request("https://charts.pages.dev/api/brief?symbol=tsla"), { PHONE: kv }, {
      now: () => NOW,
      fetchBrief: async (symbol) => {
        calls += 1;
        assert.equal(symbol, "TSLA");
        return sampleBrief();
      },
    });
    const body = (await response.json()) as PhoneBrief;
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.symbol, "TSLA");
    assert.equal(body.name, "Tesla, Inc.");
    assert.equal(body.news[0]?.publisher, "Reuters");
    assert.equal(calls, 1);
    assert.equal(kv.map.has("brief:TSLA"), true);
  });

  it("reuses the isolate cache for five minutes and throttles KV writes to six hours", async () => {
    resetBriefCache();
    const kv = memoryKv();
    let calls = 0;
    const deps = {
      now: () => NOW,
      fetchBrief: async () => {
        calls += 1;
        return sampleBrief("AMD", new Date(NOW).toISOString());
      },
    };
    await handlePhoneApi(new Request("https://charts.pages.dev/api/brief?symbol=AMD"), { PHONE: kv }, deps);
    await handlePhoneApi(new Request("https://charts.pages.dev/api/brief?symbol=AMD"), { PHONE: kv }, {
      ...deps,
      now: () => NOW + 60_000,
    });
    assert.equal(calls, 1);
    assert.equal(kv.writes.filter((key) => key === "brief:AMD").length, 1);

    resetBriefCache();
    await handlePhoneApi(new Request("https://charts.pages.dev/api/brief?symbol=AMD"), { PHONE: kv }, {
      now: () => NOW + 10 * 60_000,
      fetchBrief: async () => {
        calls += 1;
        return sampleBrief("AMD", new Date(NOW + 10 * 60_000).toISOString());
      },
    });
    assert.equal(calls, 2);
    assert.equal(kv.writes.filter((key) => key === "brief:AMD").length, 1);

    resetBriefCache();
    await handlePhoneApi(new Request("https://charts.pages.dev/api/brief?symbol=AMD"), { PHONE: kv }, {
      now: () => NOW + 7 * 60 * 60_000,
      fetchBrief: async () => {
        calls += 1;
        return sampleBrief("AMD", new Date(NOW + 7 * 60 * 60_000).toISOString());
      },
    });
    assert.equal(kv.writes.filter((key) => key === "brief:AMD").length, 2);
  });

  it("falls back to a stale KV brief when Yahoo fails, and to empty fields when nothing is cached", async () => {
    resetBriefCache();
    const kv = memoryKv();
    kv.map.set("brief:NVDA", JSON.stringify(sampleBrief("NVDA", "2026-12-08T15:00:00.000Z")));
    const stale = await handlePhoneApi(new Request("https://charts.pages.dev/api/brief?symbol=NVDA"), { PHONE: kv }, {
      now: () => NOW,
      fetchBrief: async () => {
        throw new Error("yahoo down");
      },
    });
    const staleBody = (await stale.json()) as PhoneBrief;
    assert.equal(staleBody.name, "Tesla, Inc.");
    assert.equal(staleBody.symbol, "NVDA");

    resetBriefCache();
    const empty = await handlePhoneApi(new Request("https://charts.pages.dev/api/brief?symbol=PLTR"), { PHONE: kv }, {
      now: () => NOW,
      fetchBrief: async () => null,
    });
    const emptyBody = (await empty.json()) as PhoneBrief;
    assert.equal(emptyBody.ok, true);
    assert.equal(emptyBody.symbol, "PLTR");
    assert.equal(emptyBody.summary, null);
    assert.deepEqual(emptyBody.news, []);
  });

  it("parses Yahoo payloads with missing modules and serves pushed performance on snapshot", async () => {
    const brief = briefFromYahooPayloads({
      symbol: "AAPL",
      asOf: new Date(NOW).toISOString(),
      summary: { quoteSummary: { result: [{ assetProfile: { sector: "Technology" } }] } },
      chart: { chart: { result: [{ meta: { longName: "Apple Inc.", fiftyTwoWeekLow: 160, fiftyTwoWeekHigh: 240 } }] } },
      search: {
        quotes: [{ shortname: "Apple" }],
        news: [{ title: "Apple news", publisher: "Bloomberg", link: "https://example.com/aapl", providerPublishTime: 1_699_999_000 }],
      },
    });
    assert.equal(brief.name, "Apple Inc.");
    assert.equal(brief.sector, "Technology");
    assert.equal(brief.news.length, 1);

    resetYahooBriefSession();
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "https://fc.yahoo.com") {
        return new Response("<html></html>", { status: 200, headers: { "set-cookie": "A1=abc; Path=/" } });
      }
      if (url.includes("/v1/test/getcrumb")) return new Response("crumb123", { status: 200 });
      if (url.includes("/quoteSummary/")) {
        return Response.json({
          quoteSummary: {
            result: [
              {
                assetProfile: { longBusinessSummary: "Tesla designs electric vehicles and energy products.", sector: "Consumer Cyclical", industry: "Auto Manufacturers" },
                price: { longName: "Tesla, Inc.", marketCap: { raw: 800_000_000_000 } },
                summaryDetail: { fiftyTwoWeekLow: { raw: 180 }, fiftyTwoWeekHigh: { raw: 320 }, forwardPE: { raw: 70 } },
                defaultKeyStatistics: { forwardPE: { raw: 70.2 } },
                calendarEvents: { earnings: { earningsDate: [{ raw: 1_800_000_000 }] } },
              },
            ],
          },
        });
      }
      if (url.includes("/finance/chart/")) {
        return Response.json({ chart: { result: [{ meta: { longName: "Tesla, Inc." } }] } });
      }
      if (url.includes("/finance/search")) {
        return Response.json({ news: [{ title: "Tesla headline", publisher: "Reuters", link: "https://example.com/tesla", providerPublishTime: 1_767_000_000 }] });
      }
      return new Response("missing", { status: 404 });
    };
    const live = await fetchYahooBrief("TSLA", fetchImpl, () => NOW);
    assert.equal(live.summary?.includes("electric vehicles"), true);
    assert.equal(live.marketCap, 800_000_000_000);
    assert.equal(live.forwardPe, 70.2);
    assert.equal(live.news[0]?.title, "Tesla headline");

    resetBundleCache();
    const kv = memoryKv();
    const push: PhonePush = {
      snapshot: {
        asOf: new Date(NOW).toISOString(),
        book: [{ symbol: "TSLA", bucket: ">15%", lines: [] }],
        watchlist: [],
      },
      candles: {},
      performance: {
        asOf: new Date(NOW).toISOString(),
        periods: {
          "1D": { returnPct: 0.3, spyReturnPct: 0.1, points: [{ t: new Date(NOW).toISOString(), pct: 0.3, spyPct: 0.1 }] },
        },
      },
    };
    const stored = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", {
        method: "POST",
        headers: { authorization: "Bearer test-token", "content-type": "application/json" },
        body: JSON.stringify(push),
      }),
      { PHONE: kv, PHONE_CHARTS_TOKEN: "test-token" },
    );
    assert.equal(stored.status, 200);
    const snapshot = await (await handlePhoneApi(new Request("https://charts.pages.dev/api/snapshot"), { PHONE: kv })).json();
    assert.equal(snapshot.performance.periods["1D"].returnPct, 0.3);
    assert.equal(JSON.stringify(snapshot).includes("account"), false);
  });
});
