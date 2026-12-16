import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { schwabChartQuery, schwabDailySessionDate } from "@/lib/charts/schwabOhlcv";
import type { ChartCandle, ChartQuoteMeta } from "@/lib/charts/types";
import { dayChange } from "@/lib/charts/symbolList";
import { writeStoredCandles } from "@/lib/charts/candleStore";

import { PHONE_PUSH_OFF_MS, PHONE_PUSH_RTH_MS, decidePhonePush, phoneContentHash, type PushClock } from "@/lib/phoneCharts/cadence";
import { handlePhoneApi, type PhoneKv } from "@/lib/phoneCharts/handler";
import { buildPhonePush, maybePushPhoneCharts, resetPushClock } from "@/lib/phoneCharts/push";
import { phoneQuoteFromSchwabEntry } from "@/lib/phoneCharts/quotes";
import { phoneReadout } from "@/lib/phoneCharts/readout";
import type { PhoneQuote } from "@/lib/phoneCharts/protocol";

const NOW = Date.parse("2026-12-14T16:53:00.000Z");
const PUSH_AS_OF = "2026-12-14T16:53:00.000Z";
const STALE_5M = Date.parse("2026-12-04T16:25:00.000Z");
const FRESH_5M = Date.parse("2026-12-14T16:50:00.000Z");
const FRESH_60M = Date.parse("2026-12-14T16:30:00.000Z");

const META: ChartQuoteMeta = {
  name: null,
  exchange: null,
  currency: "USD",
  marketState: "REGULAR",
  previousClose: 144.76,
  postMarket: null,
  preMarket: null,
  timezone: "America/New_York",
};

function openDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE ohlcv_points (
      provider TEXT NOT NULL, symbol TEXT NOT NULL, interval TEXT NOT NULL, ts_ms INTEGER NOT NULL,
      open REAL, high REAL, low REAL, close REAL, volume REAL,
      PRIMARY KEY (provider, symbol, interval, ts_ms)
    );
    CREATE TABLE chart_candle_cache (
      provider TEXT NOT NULL, symbol TEXT NOT NULL, interval TEXT NOT NULL,
      fetched_at TEXT NOT NULL, meta_json TEXT,
      PRIMARY KEY (provider, symbol, interval)
    );
  `);
  return db;
}

function bar(time: number | string, close: number, open = close): ChartCandle {
  return { time, open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 100 };
}

function seedStale(db: Database.Database, symbol: string): void {
  writeStoredCandles(db, symbol, "5m", [bar(STALE_5M / 1000, 132.26)], META, "2026-12-04T16:26:00.000Z");
  writeStoredCandles(db, symbol, "60m", [bar(Date.parse("2026-12-04T20:30:00.000Z") / 1000, 131)], META, "2026-12-04T20:47:00.000Z");
  writeStoredCandles(db, symbol, "1d", [bar("2026-12-11", 144.76, 140)], META, "2026-12-11T21:00:00.000Z");
}

function quote(symbolMark = 146.75): PhoneQuote {
  return {
    mark: symbolMark,
    last: 146.7,
    close: 144.76,
    change: symbolMark - 144.76,
    changePercent: (symbolMark - 144.76) / 144.76,
    extendedPrice: 147.1,
    priceTime: "2026-12-14T16:52:00.000Z",
    updatedAt: PUSH_AS_OF,
  };
}

function snapshot() {
  return {
    asOf: PUSH_AS_OF,
    book: [{ symbol: "SPCX", bucket: ">15%" as const, lines: [] }],
    watchlist: ["TSLA"],
  };
}

describe("phone bundle candles", () => {
  it("refreshes a December 4 cache through Schwab and keeps today's daily bar", async () => {
    const db = openDb();
    seedStale(db, "SPCX");
    seedStale(db, "TSLA");
    const schwabCalls: string[] = [];
    const yahooCalls: string[] = [];
    const push = await buildPhonePush(
      db,
      { flavor: "main", dataMode: "schwab", asOf: PUSH_AS_OF },
      {
        now: NOW,
        loadSnapshot: () => snapshot(),
        fetchQuotes: async () => ({ SPCX: quote(), TSLA: quote(400) }),
        source: {
          fetchSchwab: async (symbol, interval) => {
            schwabCalls.push(`${symbol}:${interval}`);
            if (interval === "5m") return [bar(FRESH_5M / 1000, 146.78, 146.2)];
            if (interval === "1d") return [bar("2026-12-11", 144.76, 140), bar("2026-12-14", 146.5, 145)];
            return [];
          },
          fetchYahoo: async (symbol, interval) => {
            yahooCalls.push(`${symbol}:${interval}`);
            if (interval === "60m") return { candles: [bar(Date.parse("2026-12-14T16:00:00.000Z") / 1000, 146.4)], meta: META };
            return { candles: [], meta: META };
          },
        },
      },
    );

    assert.ok(schwabCalls.includes("SPCX:5m"));
    assert.ok(schwabCalls.includes("SPCX:1d"));
    assert.equal(yahooCalls.includes("SPCX:5m"), false);
    assert.ok(yahooCalls.includes("SPCX:60m"));

    const five = push.candles.SPCX?.["5m"];
    assert.ok(five);
    assert.equal(five.bars[five.bars.length - 1]!.close, 146.75);
    assert.equal(five.asOf, "2026-12-14T16:50:00.000Z");
    assert.notEqual(five.asOf, PUSH_AS_OF);

    const daily = push.candles.SPCX?.["1d"];
    const today = daily?.bars.find((row) => row.time === "2026-12-14");
    assert.ok(today);
    assert.equal(today.open, 145);
    assert.equal(daily?.asOf, "2026-12-14T16:50:00.000Z");
    assert.equal(push.candles.SPCX?.["1wk"]?.bars.some((row) => row.time === "2026-12-14"), true);
    assert.equal(push.candles.SPCX?.["1mo"]?.bars.at(-1)?.time, "2026-12-01");
    assert.equal(push.snapshot.quotes?.SPCX?.mark, 146.75);
    assert.equal(push.snapshot.quotes?.SPCX?.close, 144.76);
    assert.equal(push.snapshot.quotes?.SPCX?.extendedPrice, 147.1);
    assert.equal(push.snapshot.quotes?.TSLA?.mark, 400);
    assert.deepEqual(Object.keys(push.snapshot.quotes ?? {}).sort(), ["SPCX", "TSLA"]);
  });

  it("falls back to Yahoo when Schwab is still stuck on December 4", async () => {
    const db = openDb();
    seedStale(db, "SPCX");
    const yahooCalls: string[] = [];
    const push = await buildPhonePush(
      db,
      { flavor: "main", dataMode: "schwab", asOf: PUSH_AS_OF },
      {
        now: NOW,
        loadSnapshot: () => ({ ...snapshot(), watchlist: [] }),
        fetchQuotes: async () => ({ SPCX: quote() }),
        source: {
          fetchSchwab: async (_symbol, interval) => {
            if (interval === "5m") return [bar(STALE_5M / 1000, 132.26)];
            if (interval === "1d") return [bar("2026-12-11", 144.76, 140)];
            return [];
          },
          fetchYahoo: async (_symbol, interval) => {
            yahooCalls.push(interval);
            if (interval === "5m") return { candles: [bar(FRESH_5M / 1000, 146.78, 146.2)], meta: META };
            if (interval === "1d") return { candles: [bar("2026-12-11", 144.76, 140), bar("2026-12-14", 146.5, 145)], meta: META };
            if (interval === "60m") return { candles: [bar(FRESH_60M / 1000, 146)], meta: META };
            return { candles: [], meta: META };
          },
        },
      },
    );
    assert.ok(yahooCalls.includes("5m"));
    assert.ok(yahooCalls.includes("1d"));
    const five = push.candles.SPCX?.["5m"];
    assert.equal(five?.bars.at(-1)?.time, FRESH_5M / 1000);
    assert.equal(five?.asOf, "2026-12-14T16:50:00.000Z");
    assert.equal(push.candles.SPCX?.["1d"]?.bars.some((row) => row.time === "2026-12-14"), true);
  });

  it("does not stamp a stale series with the push clock or paint today's price onto a December 4 bar", async () => {
    const db = openDb();
    seedStale(db, "SPCX");
    const push = await buildPhonePush(
      db,
      { flavor: "main", dataMode: "schwab", asOf: PUSH_AS_OF },
      {
        now: NOW,
        loadSnapshot: () => ({ ...snapshot(), watchlist: [] }),
        fetchQuotes: async () => ({ SPCX: quote() }),
        source: {
          fetchSchwab: async () => [],
          fetchYahoo: async () => ({ candles: [], meta: META }),
        },
      },
    );
    const five = push.candles.SPCX?.["5m"];
    assert.equal(five?.bars.at(-1)?.close, 132.26);
    assert.equal(five?.asOf, "2026-12-04T16:25:00.000Z");
    assert.notEqual(five?.asOf, PUSH_AS_OF);
    const readout = phoneReadout({
      quote: push.snapshot.quotes?.SPCX,
      now: new Date(NOW),
      seriesAsOf: five?.asOf,
      fallback: { price: 132.26, change: dayChange(132.26, 132.42) },
    });
    assert.equal(readout.price, 146.75);
    assert.equal(readout.stale, true);
    assert.ok(Math.abs((readout.change.percent ?? 0) - ((146.75 - 144.76) / 144.76) * 100) < 0.02);
  });

  it("leaves a fresh cache alone and still reports the bar time", async () => {
    const db = openDb();
    const fetchedAt = new Date(NOW - 60_000).toISOString();
    writeStoredCandles(db, "SPCX", "5m", [bar(FRESH_5M / 1000, 146.78, 146.2)], META, fetchedAt);
    writeStoredCandles(db, "SPCX", "60m", [bar(FRESH_60M / 1000, 146)], META, fetchedAt);
    writeStoredCandles(db, "SPCX", "1d", [bar("2026-12-14", 146.5, 145)], META, fetchedAt);
    let calls = 0;
    const push = await buildPhonePush(
      db,
      { flavor: "main", dataMode: "schwab", asOf: PUSH_AS_OF },
      {
        now: NOW,
        loadSnapshot: () => ({ ...snapshot(), watchlist: [] }),
        fetchQuotes: async () => ({ SPCX: quote() }),
        source: {
          fetchSchwab: async () => {
            calls += 1;
            return [];
          },
          fetchYahoo: async () => {
            calls += 1;
            return { candles: [], meta: META };
          },
        },
      },
    );
    assert.equal(calls, 0);
    assert.equal(push.candles.SPCX?.["5m"]?.asOf, "2026-12-14T16:50:00.000Z");
    assert.equal(push.candles.SPCX?.["1d"]?.asOf, "2026-12-14T16:50:00.000Z");
  });
});

describe("phone quote header", () => {
  it("uses the Schwab mark, and outside regular hours also shows the extended print", () => {
    const entry = phoneQuoteFromSchwabEntry(
      {
        quote: {
          lastPrice: 146.7,
          mark: 146.75,
          closePrice: 144.76,
          netChange: 1.99,
          netPercentChangeInDouble: 0.01374,
        },
        extended: { lastPrice: 147.1 },
      },
      PUSH_AS_OF,
    );
    assert.equal(entry.mark, 146.75);
    assert.equal(entry.close, 144.76);
    assert.equal(entry.extendedPrice, 147.1);

    const session = phoneReadout({
      quote: entry,
      now: new Date(NOW),
      seriesAsOf: "2026-12-04T16:26:00.000Z",
      fallback: { price: 132.26, change: dayChange(132.26, 132.42) },
    });
    assert.equal(session.price, 146.75);
    assert.notEqual(session.price, 132.26);
    assert.equal(session.extended, null);
    assert.equal(session.stale, true);

    const after = phoneReadout({
      quote: entry,
      now: new Date("2026-12-14T21:30:00.000Z"),
      seriesAsOf: "2026-12-04T16:26:00.000Z",
    });
    assert.equal(after.price, 146.75);
    assert.equal(after.extended?.phase, "afterHours");
    assert.equal(after.extended?.price, 147.1);
    assert.equal(after.stale, false);
  });

  it("keeps quotes on the snapshot the phone worker stores", async () => {
    const db = openDb();
    seedStale(db, "SPCX");
    const push = await buildPhonePush(
      db,
      { flavor: "main", dataMode: "schwab", asOf: PUSH_AS_OF },
      {
        now: NOW,
        loadSnapshot: () => ({ ...snapshot(), watchlist: [] }),
        fetchQuotes: async () => ({ SPCX: quote() }),
        source: {
          fetchSchwab: async (_symbol, interval) => (interval === "5m" ? [bar(FRESH_5M / 1000, 146.78, 146.2)] : interval === "1d" ? [bar("2026-12-14", 146.5, 145)] : []),
          fetchYahoo: async (_symbol, interval) =>
            interval === "60m" ? { candles: [bar(FRESH_60M / 1000, 146)], meta: META } : { candles: [], meta: META },
        },
      },
    );
    const same: PhoneQuote = { ...quote(), updatedAt: "2026-12-14T17:00:00.000Z" };
    const moved: PhoneQuote = { ...same, mark: 147 };
    assert.equal(phoneContentHash(push), phoneContentHash({ ...push, snapshot: { ...push.snapshot, quotes: { SPCX: same } } }));
    assert.notEqual(phoneContentHash(push), phoneContentHash({ ...push, snapshot: { ...push.snapshot, quotes: { SPCX: moved } } }));

    const kv: PhoneKv & { map: Map<string, string> } = {
      map: new Map(),
      get: async (key) => kv.map.get(key) ?? null,
      put: async (key, value) => {
        kv.map.set(key, value);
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
    const body = (await (await handlePhoneApi(new Request("https://charts.pages.dev/api/snapshot"), { PHONE: kv, PHONE_CHARTS_TOKEN: "test-token" })).json()) as {
      snapshot: { quotes: { SPCX: PhoneQuote } };
    };
    assert.equal(body.snapshot.quotes.SPCX.mark, 146.75);
  });
});

describe("phone push throttle", () => {
  it("waits five minutes during the session, three hours off hours, and still forces a sync", async () => {
    assert.equal(PHONE_PUSH_RTH_MS, 5 * 60 * 1000);
    assert.equal(PHONE_PUSH_OFF_MS, 3 * 60 * 60 * 1000);
    const sessionWrites = (6.5 * 60) / 5;
    const offWrites = Math.ceil((17.5 * 60) / 180);
    assert.equal(sessionWrites, 78);
    assert.ok(sessionWrites + offWrites < 150, `busy-day bundle writes ${sessionWrites + offWrites}`);

    const clock: PushClock = { lastAt: 0, hash: null };
    const open = decidePhonePush({ now: NOW, rth: true, hash: "a", clock, force: false });
    assert.equal(open.push, true);
    clock.lastAt = NOW;
    clock.hash = "a";
    assert.equal(decidePhonePush({ now: NOW + 4 * 60 * 1000, rth: true, hash: "b", clock, force: false }).reason, "throttled");
    assert.equal(decidePhonePush({ now: NOW + 5 * 60 * 1000, rth: true, hash: "b", clock, force: false }).push, true);
    assert.equal(decidePhonePush({ now: NOW + 60_000, rth: true, hash: "b", clock, force: true }).reason, "force");
    clock.hash = "same";
    assert.equal(decidePhonePush({ now: NOW + 5 * 60 * 1000, rth: true, hash: "same", clock, force: false }).reason, "unchanged");

    resetPushClock();
    const db = new Database(":memory:");
    let builds = 0;
    const env = { PHONE_CHARTS_URL: "https://charts.example", PHONE_CHARTS_TOKEN: "t" };
    const clockBox: PushClock = { lastAt: 0, hash: null };
    const deps = {
      db,
      env,
      rth: true,
      clock: clockBox,
      fetchImpl: async () => new Response(null, { status: 200 }),
      loadSnapshot: () => ({ asOf: PUSH_AS_OF, book: [], watchlist: [] }),
      fetchQuotes: async () => {
        builds += 1;
        return {};
      },
      source: {
        fetchSchwab: async () => [] as ChartCandle[],
        fetchYahoo: async () => ({ candles: [] as ChartCandle[], meta: META }),
      },
    };
    const first = await maybePushPhoneCharts({ flavor: "main", dataMode: "schwab", asOf: PUSH_AS_OF }, { ...deps, now: NOW });
    assert.equal(first.skipped, undefined);
    assert.equal(builds, 1);
    const early = await maybePushPhoneCharts({ flavor: "main", dataMode: "schwab", asOf: PUSH_AS_OF }, { ...deps, now: NOW + 60_000 });
    assert.equal(early.reason, "throttled");
    assert.equal(builds, 1);
    const forced = await maybePushPhoneCharts(
      { flavor: "main", dataMode: "schwab", asOf: PUSH_AS_OF, force: true },
      { ...deps, now: NOW + 2 * 60_000 },
    );
    assert.equal(forced.reason, "force");
    assert.equal(builds, 2);
    db.close();
  });
});

describe("Schwab chart history request", () => {
  it("asks through now and does not offer a 60-minute frequency", () => {
    const daily = schwabChartQuery("1d", NOW);
    const five = schwabChartQuery("5m", NOW);
    assert.equal(daily?.get("endDate"), String(NOW));
    assert.equal(five?.get("endDate"), String(NOW));
    assert.equal(five?.get("needExtendedHoursData"), "true");
    assert.equal(schwabChartQuery("60m", NOW), null);
    assert.equal(schwabDailySessionDate(Date.parse("2026-12-14T14:30:00.000Z")), "2026-12-14");
    assert.equal(schwabDailySessionDate(Date.parse("2026-12-14T05:00:00.000Z")), "2026-12-14");
    assert.equal(schwabDailySessionDate(Date.parse("2026-12-14T00:00:00.000Z")), "2026-12-14");
  });
});
