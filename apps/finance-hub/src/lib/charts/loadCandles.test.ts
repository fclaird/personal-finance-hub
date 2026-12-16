import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { writeStoredCandles } from "@/lib/charts/candleStore";
import { loadChartCandles } from "@/lib/charts/loadCandles";
import type { ChartQuoteMeta } from "@/lib/charts/types";

const META: ChartQuoteMeta = {
  name: "Invesco QQQ",
  exchange: "NASDAQ",
  currency: "USD",
  marketState: null,
  previousClose: null,
  postMarket: null,
  preMarket: null,
  timezone: "America/New_York",
};

function chartDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE ohlcv_points (
      provider TEXT NOT NULL,
      symbol TEXT NOT NULL,
      interval TEXT NOT NULL,
      ts_ms INTEGER NOT NULL,
      open REAL,
      high REAL,
      low REAL,
      close REAL,
      volume REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (provider, symbol, interval, ts_ms)
    );
    CREATE TABLE chart_candle_cache (
      provider TEXT NOT NULL,
      symbol TEXT NOT NULL,
      interval TEXT NOT NULL,
      fetched_at TEXT NOT NULL,
      meta_json TEXT,
      PRIMARY KEY (provider, symbol, interval)
    );
  `);
  return db;
}

describe("loadChartCandles", () => {
  it("serves stored candles with a stale flag when Schwab does not answer", async () => {
    const db = chartDb();
    const now = Date.parse("2026-12-15T15:34:46.000Z");
    writeStoredCandles(
      db,
      "QQQ",
      "1d",
      [{ time: "2026-12-12", open: 100, high: 110, low: 90, close: 105, volume: 10 }],
      META,
      "2026-12-14T00:00:00.000Z",
    );
    let schwabCalls = 0;
    const previous = process.env.FINANCE_HUB_APP_LOG;
    process.env.FINANCE_HUB_APP_LOG = "0";
    try {
      const started = Date.now();
      const loaded = await loadChartCandles(db, "QQQ", "1d", {
        now: () => now,
        timeoutMs: 40,
        fetchSchwab: () => {
          schwabCalls += 1;
          return new Promise(() => {});
        },
        fetchYahoo: () => new Promise(() => {}),
      });
      assert.ok(Date.now() - started < 1_000);
      assert.equal(schwabCalls, 1);
      assert.equal(loaded.stale, true);
      assert.equal(loaded.fromCache, true);
      assert.equal(loaded.candles.length, 1);
      assert.equal(loaded.candles[0]?.close, 105);
    } finally {
      if (previous === undefined) delete process.env.FINANCE_HUB_APP_LOG;
      else process.env.FINANCE_HUB_APP_LOG = previous;
      db.close();
    }
  });
});
