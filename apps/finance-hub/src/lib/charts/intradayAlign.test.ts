import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { readStoredCandles, writeStoredCandles } from "@/lib/charts/candleStore";
import { alignedIntradayCandles, withoutTrailingUnalignedQuote } from "@/lib/charts/intradayAlign";
import { loadChartCandles } from "@/lib/charts/loadCandles";
import type { ChartCandle, ChartQuoteMeta } from "@/lib/charts/types";
import { barsForPhoneInterval } from "@/lib/phoneCharts/candles";
import { PHONE_BAR_CAP } from "@/lib/phoneCharts/protocol";

const META: ChartQuoteMeta = {
  name: "SP Funds",
  exchange: "NYSE",
  currency: "USD",
  marketState: "REGULAR",
  previousClose: 140,
  postMarket: null,
  preMarket: null,
  timezone: "America/New_York",
};

function bar(time: number | string, close: number, volume = 1): ChartCandle {
  return { time, open: close, high: close + 1, low: close - 1, close, volume };
}

function chartDb(): Database.Database {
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

describe("intraday alignment", () => {
  it("keeps 60m bars on the hour and half hour, including a zero-volume extended bar", () => {
    const extended = Date.parse("2026-12-16T13:00:00.000Z") / 1000;
    const half = Date.parse("2026-12-16T15:30:00.000Z") / 1000;
    const hour = Date.parse("2026-12-16T22:00:00.000Z") / 1000;
    const quote = Date.parse("2026-12-16T22:24:09.000Z") / 1000;
    const odd = Date.parse("2026-12-16T18:02:25.000Z") / 1000;
    const bars = [
      bar(extended, 140, 0),
      bar(half, 147, 1000),
      bar(hour, 148.2, 10),
      bar(quote, 150.21, 0),
      bar(odd, 149, 8),
    ];
    const kept = alignedIntradayCandles(bars, "60m");
    assert.deepEqual(
      kept.map((row) => row.time),
      [extended, half, hour],
    );
    assert.equal(kept[0]!.volume, 0);
    assert.equal(kept[0]!.close, 140);
  });

  it("keeps 5m and 15m bars on their grids and drops odd-second quotes", () => {
    const five = Date.parse("2026-12-16T15:35:00.000Z") / 1000;
    const fiveQuote = Date.parse("2026-12-16T15:37:12.000Z") / 1000;
    const fiveKept = alignedIntradayCandles([bar(five, 10, 0), bar(fiveQuote, 11, 0)], "5m");
    assert.deepEqual(
      fiveKept.map((row) => row.time),
      [five],
    );
    assert.equal(fiveKept[0]!.volume, 0);

    const quarter = Date.parse("2026-12-16T15:45:00.000Z") / 1000;
    const quarterQuote = Date.parse("2026-12-16T15:47:03.000Z") / 1000;
    assert.deepEqual(
      alignedIntradayCandles([bar(quarter, 12, 0), bar(quarterQuote, 12, 0)], "15m").map((row) => row.time),
      [quarter],
    );
  });

  it("leaves daily, weekly, and monthly bars untouched", () => {
    const daily = [bar("2026-12-16", 10, 0), bar("2026-12-15", 9, 0)];
    assert.equal(alignedIntradayCandles(daily, "1d"), daily);
    assert.equal(alignedIntradayCandles(daily, "1wk"), daily);
    assert.equal(alignedIntradayCandles(daily, "1mo"), daily);
    assert.equal(withoutTrailingUnalignedQuote(daily, "1d"), daily);
  });

  it("drops only the trailing unaligned quote before a write", () => {
    const hour = Date.parse("2026-12-16T22:00:00.000Z") / 1000;
    const earlier = hour - 85;
    const quote = Date.parse("2026-12-16T22:24:09.000Z") / 1000;
    const dropped = withoutTrailingUnalignedQuote([bar(earlier, 1), bar(hour, 2), bar(quote, 3, 0)], "60m");
    assert.deepEqual(
      dropped.map((row) => row.time),
      [earlier, hour],
    );
    const aligned = [bar(hour - 1800, 1), bar(hour, 2)];
    assert.equal(withoutTrailingUnalignedQuote(aligned, "60m"), aligned);
  });

  it("hides stored off-grid points on read and does not insert a new trailing quote", async () => {
    const db = chartDb();
    const extended = Date.parse("2026-12-16T13:00:00.000Z") / 1000;
    const half = Date.parse("2026-12-16T15:30:00.000Z") / 1000;
    const hour = Date.parse("2026-12-16T22:00:00.000Z") / 1000;
    const oldQuote = Date.parse("2026-12-14T22:26:25.000Z") / 1000;
    const newQuote = Date.parse("2026-12-16T22:24:09.000Z") / 1000;
    writeStoredCandles(
      db,
      "SPCX",
      "60m",
      [bar(extended, 140, 0), bar(half, 147), bar(oldQuote, 141, 0)],
      META,
      "2026-12-14T22:26:25.000Z",
    );
    const before = readStoredCandles(db, "SPCX", "60m");
    assert.deepEqual(
      before.map((row) => row.time),
      [extended, half],
    );
    assert.equal(before[0]!.volume, 0);
    const storedBefore = db.prepare(`SELECT COUNT(*) AS n FROM ohlcv_points WHERE symbol = 'SPCX' AND interval = '60m'`).get() as { n: number };
    assert.equal(storedBefore.n, 3);

    const now = Date.parse("2026-12-16T22:25:00.000Z");
    const loaded = await loadChartCandles(db, "SPCX", "60m", {
      now: () => now,
      fetchSchwab: async () => [],
      fetchYahoo: async () => ({
        candles: [bar(extended, 140, 0), bar(half, 147), bar(hour, 148.2, 10), bar(newQuote, 150.21, 0)],
        meta: META,
      }),
    });
    assert.deepEqual(
      loaded.candles.map((row) => row.time),
      [extended, half, hour],
    );
    const times = (
      db.prepare(`SELECT ts_ms FROM ohlcv_points WHERE symbol = 'SPCX' AND interval = '60m' ORDER BY ts_ms`).all() as Array<{ ts_ms: number }>
    ).map((row) => row.ts_ms / 1000);
    assert.ok(times.includes(oldQuote));
    assert.equal(times.includes(newQuote), false);
    assert.ok(times.includes(hour));
    db.close();
  });

  it("omits a trailing 5m quote from the Schwab write", async () => {
    const db = chartDb();
    const five = Date.parse("2026-12-16T15:30:00.000Z") / 1000;
    const quote = Date.parse("2026-12-16T15:33:07.000Z") / 1000;
    const now = Date.parse("2026-12-16T15:34:00.000Z");
    let yahoo = 0;
    const loaded = await loadChartCandles(db, "SPCX", "5m", {
      now: () => now,
      fetchSchwab: async () => [bar(five, 10, 0), bar(quote, 10.2, 0)],
      fetchYahoo: async () => {
        yahoo += 1;
        return { candles: [], meta: META };
      },
    });
    assert.equal(yahoo, 0);
    assert.deepEqual(
      loaded.candles.map((row) => row.time),
      [five],
    );
    assert.equal(loaded.candles[0]!.volume, 0);
    const times = (
      db.prepare(`SELECT ts_ms FROM ohlcv_points WHERE symbol = 'SPCX' AND interval = '5m'`).all() as Array<{ ts_ms: number }>
    ).map((row) => row.ts_ms / 1000);
    assert.deepEqual(times, [five]);
    db.close();
  });
});

describe("phone series bars", () => {
  it("patches the last real 60m bar after the quote point is removed", () => {
    const extended = Date.parse("2026-12-16T13:00:00.000Z") / 1000;
    const half = Date.parse("2026-12-16T15:30:00.000Z") / 1000;
    const hour = Date.parse("2026-12-16T22:00:00.000Z") / 1000;
    const quote = Date.parse("2026-12-16T22:24:09.000Z") / 1000;
    const now = Date.parse("2026-12-16T22:24:09.000Z");
    const bars = [
      { time: extended, open: 140, high: 141, low: 139, close: 140, volume: 0 },
      { time: half, open: 142, high: 148, low: 141, close: 147, volume: 1000 },
      { time: hour, open: 147.5, high: 149, low: 147, close: 148.2, volume: 10 },
      { time: quote, open: 147.4989, high: 150.21, low: 147.4989, close: 150.21, volume: 0 },
    ];
    const view = barsForPhoneInterval(bars, "60m", 150.21, now, Date.parse("2026-12-16T22:24:09.000Z"));
    assert.deepEqual(
      view.map((row) => row.time),
      [extended, half, hour],
    );
    const last = view[view.length - 1]!;
    assert.equal(last.time, hour);
    assert.equal(last.open, 147.5);
    assert.equal(last.high, 150.21);
    assert.equal(last.low, 147);
    assert.equal(last.close, 150.21);
    assert.equal(view[0]!.volume, 0);
  });

  it("filters before the phone cap so stray quotes do not crowd out real bars", () => {
    const start = Date.parse("2024-01-02T14:30:00.000Z") / 1000;
    const real = Array.from({ length: PHONE_BAR_CAP["60m"] + 50 }, (_, i) => bar(start + i * 1800, 100 + i));
    const junk = Array.from({ length: 80 }, (_, i) => bar(start + real.length * 1800 + 25 + i, 1, 0));
    const view = barsForPhoneInterval([...real, ...junk], "60m", null, Date.parse("2024-06-01T00:00:00.000Z"), null);
    assert.equal(view.length, PHONE_BAR_CAP["60m"]);
    assert.equal(view[0]!.time, real[50]!.time);
    assert.equal(view[view.length - 1]!.time, real[real.length - 1]!.time);
  });

  it("leaves a daily bar in place", () => {
    const daily = [bar("2026-12-16", 10, 0)];
    const view = barsForPhoneInterval(daily, "1d", null, Date.parse("2026-12-16T22:00:00.000Z"), null);
    assert.equal(view.length, 1);
    assert.equal(view[0]!.time, "2026-12-16");
    assert.equal(view[0]!.volume, 0);
  });
});
