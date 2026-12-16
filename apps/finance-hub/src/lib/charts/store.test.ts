import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { bookOverlayFromRows, bookTickers, loadBookOverlay, strikeMark } from "@/lib/charts/bookOverlay";
import { hiddenChartBookSymbols } from "@/lib/charts/chartBookFilter";
import { readStoredCandles, writeStoredCandles } from "@/lib/charts/candleStore";
import { readDrawingDocument, writeDrawingDocument } from "@/lib/charts/drawingStore";
import { candlesFromPayload, metaFromPayload, yahooChartUrl, type YahooOhlcvPayload } from "@/lib/charts/yahooOhlcv";

describe("yahoo candles", () => {
  it("keeps the New York session date and drops empty prints", () => {
    const payload: YahooOhlcvPayload = {
      meta: { longName: "Tesla, Inc.", fullExchangeName: "NasdaqGS", marketState: "POST", postMarketPrice: 381.2 },
      timestamp: [Date.UTC(2024, 0, 2, 14, 30) / 1000, Date.UTC(2024, 0, 3, 14, 30) / 1000],
      open: [10, null],
      high: [12, 1],
      low: [9, 1],
      close: [11, 1],
      volume: [100, 5],
    };
    const candles = candlesFromPayload(payload, "1d");
    assert.equal(candles.length, 1);
    assert.equal(candles[0]!.time, "2024-01-02");
    assert.equal(candles[0]!.close, 11);
    const meta = metaFromPayload(payload);
    assert.equal(meta.name, "Tesla, Inc.");
    assert.equal(meta.exchange, "NASDAQ");
    assert.equal(meta.postMarket?.price, 381.2);
  });

  it("asks Yahoo for ten years of daily bars so the history stays daily", () => {
    const url = yahooChartUrl("TSLA", "1d");
    assert.match(url, /interval=1d/);
    assert.match(url, /range=10y/);
    assert.match(url, /includePrePost=false/);
  });

  it("asks Yahoo for premarket and after-hours bars on intraday charts and keeps them", () => {
    for (const interval of ["5m", "15m", "60m"] as const) {
      const url = yahooChartUrl("SPY", interval);
      assert.match(url, /includePrePost=true/);
    }
    const premarket = Date.UTC(2026, 11, 14, 13, 35) / 1000;
    const candles = candlesFromPayload(
      {
        meta: {},
        timestamp: [premarket, Date.UTC(2026, 11, 14, 14, 30) / 1000],
        open: [1, 2],
        high: [1, 2],
        low: [1, 2],
        close: [1, 2],
        volume: [10, 10],
      },
      "5m",
    );
    assert.equal(candles.length, 2);
    assert.equal(candles[0]!.time, premarket);
  });
});

describe("candle cache", () => {
  it("round-trips a daily bar on the same session date", () => {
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
    writeStoredCandles(
      db,
      "TSLA",
      "1d",
      [{ time: "2024-01-02", open: 10, high: 12, low: 9, close: 11, volume: 100 }],
      {
        name: "Tesla, Inc.",
        exchange: "NASDAQ",
        currency: "USD",
        marketState: "CLOSED",
        previousClose: 10,
        postMarket: null,
        preMarket: null,
        timezone: "America/New_York",
      },
    );
    writeStoredCandles(
      db,
      "TSLA",
      "1d",
      [{ time: "2024-01-02", open: 10, high: 13, low: 9, close: 12.5, volume: 120 }],
      {
        name: "Tesla, Inc.",
        exchange: "NASDAQ",
        currency: "USD",
        marketState: "CLOSED",
        previousClose: 10,
        postMarket: null,
        preMarket: null,
        timezone: "America/New_York",
      },
    );
    const rows = readStoredCandles(db, "TSLA", "1d");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.time, "2024-01-02");
    assert.equal(rows[0]!.close, 12.5);
  });
});

describe("drawing store", () => {
  it("saves and reloads a document", () => {
    const db = new Database(":memory:");
    db.exec(`CREATE TABLE chart_drawings (symbol TEXT PRIMARY KEY, document_json TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    writeDrawingDocument(db, "TSLA", {
      version: 1,
      locked: false,
      hidden: false,
      drawings: [
        {
          id: "line-1",
          type: "hline",
          a: { time: "2024-01-02", price: 250 },
          color: "#F23645",
          width: 2,
          dash: "dashed",
        },
      ],
    });
    const loaded = readDrawingDocument(db, "TSLA");
    assert.equal(loaded.drawings.length, 1);
    assert.equal(loaded.drawings[0]!.type, "hline");
  });

  it("round-trips a drawing whose points sit after the last bar", () => {
    const db = new Database(":memory:");
    db.exec(`CREATE TABLE chart_drawings (symbol TEXT PRIMARY KEY, document_json TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    const futureUnix = 1_893_456_000;
    writeDrawingDocument(db, "QQQ", {
      version: 1,
      locked: false,
      hidden: false,
      drawings: [
        {
          id: "future-ray",
          type: "ray",
          a: { time: "2026-12-14", price: 610.25 },
          b: { time: "2027-06-15", price: 640 },
          color: "#E4E4E7",
          width: 2,
          dash: "solid",
        },
        {
          id: "future-trend",
          type: "trend",
          a: { time: futureUnix, price: 20.5 },
          b: { time: futureUnix + 60 * 60 * 24 * 40, price: 28 },
          color: "#9BB6E8",
          width: 1,
          dash: "solid",
        },
      ],
    });
    const loaded = readDrawingDocument(db, "QQQ");
    const ray = loaded.drawings.find((drawing) => drawing.id === "future-ray");
    const trend = loaded.drawings.find((drawing) => drawing.id === "future-trend");
    assert.equal(ray?.type, "ray");
    if (ray?.type !== "ray" || trend?.type !== "trend") return;
    assert.equal(ray.b.time, "2027-06-15");
    assert.equal(ray.b.price, 640);
    assert.equal(trend.a.time, futureUnix);
    assert.equal(trend.a.price, 20.5);
    assert.equal(trend.b.time, futureUnix + 60 * 60 * 24 * 40);
  });
});

describe("book tickers", () => {
  it("lists underlyings for equities and options", () => {
    assert.deepEqual(
      bookTickers([
        { securityType: "equity", symbol: "tsla" },
        { securityType: "option", symbol: "TSLA  260619C00260000", effectiveUnderlyingSymbol: "TSLA" },
        { securityType: "option", symbol: "NVDA  260619P00100000", underlyingSymbol: "NVDA" },
        { securityType: "equity", symbol: "CASH" },
      ]),
      ["NVDA", "TSLA"],
    );
  });

  it("lists an option-only underlying and leaves a 529 Vanguard fund hidden", () => {
    const positions = [
      { securityType: "option", symbol: "MU    261218C00150000", effectiveUnderlyingSymbol: "MU", quantity: -2 },
      { securityType: "equity", symbol: "AAPL", quantity: 10 },
      {
        accountId: "manual_529",
        securityType: "fund",
        symbol: "VTSAX",
        securityName: "Vanguard Total Stock Market Index Fund",
        quantity: 40,
      },
    ];
    const hidden = hiddenChartBookSymbols(positions, [
      { id: "manual_529", name: "Vanguard 529", accountBucket: "529" },
      { id: "schwab_book", name: "Brokerage", accountBucket: "brokerage" },
    ]);
    assert.deepEqual(
      bookTickers(positions).filter((symbol) => !hidden.has(symbol)),
      ["AAPL", "MU"],
    );
  });
});

describe("book overlay", () => {
  it("groups strikes and expiries for the underlying", () => {
    const overlay = bookOverlayFromRows("TSLA", [
      {
        symbol: "TSLA  260619C00260000",
        name: null,
        underlying: "TSLA",
        strike: 260,
        expiration: "2026-06-19",
        right: "C",
        quantity: -1,
      },
      {
        symbol: "TSLA  260619P00250000",
        name: null,
        underlying: null,
        strike: null,
        expiration: null,
        right: null,
        quantity: -2,
      },
    ]);
    assert.deepEqual(
      overlay.strikes.map((row) => row.strike),
      [250, 260],
    );
    assert.deepEqual(overlay.expiries, ["2026-06-19"]);
    assert.equal(overlay.strikes[0]!.right, "P");
    assert.equal(overlay.strikes[0]!.quantity, -2);
    assert.equal(strikeMark("P", -2).arrow, "up");
    assert.equal(strikeMark("P", -2).color, "#F23645");
    assert.equal(strikeMark("C", -1).arrow, "down");
    assert.equal(strikeMark("C", 1).arrow, "up");
    assert.equal(strikeMark("C", 1).color, "#089981");
    assert.equal(strikeMark("P", 1).arrow, "down");
  });

  it("reads the latest snapshot for the flavor", () => {
    const db = new Database(":memory:");
    db.exec(`
      CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT);
      CREATE TABLE holding_snapshots (id TEXT PRIMARY KEY, account_id TEXT, as_of TEXT);
      CREATE TABLE securities (
        id TEXT PRIMARY KEY, symbol TEXT, name TEXT, security_type TEXT,
        underlying_security_id TEXT, option_type TEXT, expiration_date TEXT, strike_price REAL
      );
      CREATE TABLE positions (id TEXT PRIMARY KEY, snapshot_id TEXT, security_id TEXT, quantity REAL);
    `);
    db.prepare(`INSERT INTO accounts (id, name) VALUES ('schwab_charttest', 'Broker')`).run();
    db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('old', 'schwab_charttest', '2026-01-01'), ('new', 'schwab_charttest', '2026-11-01')`).run();
    db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('eq', 'TSLA', 'Tesla', 'equity')`).run();
    db.prepare(
      `INSERT INTO securities (id, symbol, name, security_type, underlying_security_id, option_type, expiration_date, strike_price)
       VALUES ('opt', 'TSLA  261218C00400000', 'TSLA call', 'option', 'eq', 'C', '2026-12-18', 400)`,
    ).run();
    db.prepare(`INSERT INTO positions (id, snapshot_id, security_id, quantity) VALUES ('p1', 'old', 'opt', -9), ('p2', 'new', 'opt', -1)`).run();
    const overlay = loadBookOverlay(db, "TSLA", "main", "auto");
    assert.equal(overlay.strikes.length, 1);
    assert.equal(overlay.strikes[0]!.strike, 400);
    assert.equal(overlay.strikes[0]!.quantity, -1);
    assert.deepEqual(overlay.expiries, ["2026-12-18"]);
  });
});
