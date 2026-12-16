import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CHART_INTERVAL_STORAGE_KEY, readStoredInterval, writeStoredInterval } from "@/lib/charts/intervals";
import {
  changeTone,
  CHANGE_TONE_COLOR,
  dayChange,
  exposureSize,
  formatListChange,
  combineBookAndWatchlist,
  combinedChartSymbols,
  readChangeMode,
  resolveChartSymbol,
  sortBookBySize,
  sortByExposure,
  sortBySizeBucket,
  stepTicker,
} from "@/lib/charts/symbolList";
import { visibleCandleSlice, visibleProfileBinCount, volumeProfile } from "@/lib/charts/volumeProfile";

describe("timeframe persistence", () => {
  it("restores the last interval and ignores a bad stored value", () => {
    const storage = new Map<string, string>();
    const box = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
    };
    assert.equal(readStoredInterval(box), "1d");
    writeStoredInterval(box, "1wk");
    assert.equal(storage.get(CHART_INTERVAL_STORAGE_KEY), "1wk");
    assert.equal(readStoredInterval(box), "1wk");
    storage.set(CHART_INTERVAL_STORAGE_KEY, "4h");
    assert.equal(readStoredInterval(box), "1d");
  });
});

describe("book sort and day change", () => {
  it("orders the book by absolute delta-adjusted exposure, largest first", () => {
    const size = new Map<string, number>([
      ["TSLA", exposureSize({ spotMarketValue: 1000, syntheticMarketValue: 500 })],
      ["AAPL", exposureSize({ spotMarketValue: 200, syntheticMarketValue: -800 })],
      ["NVDA", exposureSize({ spotMarketValue: 100, syntheticMarketValue: 50 })],
    ]);
    assert.deepEqual(sortByExposure(["NVDA", "TSLA", "AAPL"], size), ["TSLA", "AAPL", "NVDA"]);
  });

  it("orders phone book rows by size bucket, biggest first, keeping the prior order inside a bucket", () => {
    const rows = [
      { symbol: "F", bucket: "<2%" as const },
      { symbol: "NVDA", bucket: "5-15%" as const },
      { symbol: "AAPL", bucket: "2-5%" as const },
      { symbol: "TSLA", bucket: ">15%" as const },
      { symbol: "AMD", bucket: "5-15%" as const },
    ];
    assert.deepEqual(
      sortBySizeBucket(rows).map((row) => row.symbol),
      ["TSLA", "NVDA", "AMD", "AAPL", "F"],
    );
  });

  it("ranks a book by share when every row has one, and keeps bucket order when share is missing", () => {
    const sized = [
      { symbol: "AAPL", bucket: "5-15%" as const, share: 0.06 },
      { symbol: "NVDA", bucket: "5-15%" as const, share: 0.14 },
      { symbol: "TSLA", bucket: ">15%" as const, share: 0.2 },
      { symbol: "F", bucket: "<2%" as const, share: 0.01 },
    ];
    assert.deepEqual(
      sortBookBySize(sized).map((row) => row.symbol),
      ["TSLA", "NVDA", "AAPL", "F"],
    );
    const legacy = sized.map(({ symbol, bucket }) => ({ symbol, bucket }));
    assert.deepEqual(
      sortBookBySize(legacy).map((row) => row.symbol),
      ["TSLA", "AAPL", "NVDA", "F"],
    );
    assert.deepEqual(
      sortBookBySize([
        { symbol: "BIG", bucket: "5-15%" as const, share: 0.9 },
        { symbol: "SMALL", bucket: ">15%" as const },
      ]).map((row) => row.symbol),
      ["SMALL", "BIG"],
    );
  });

  it("colors a gain green, a loss red, and zero or a missing print neutral", () => {
    const up = dayChange(110, 100);
    const down = dayChange(90, 100);
    const flat = dayChange(100, 100);
    const missing = dayChange(null, 100);
    assert.equal(up.percent, 10);
    assert.equal(up.dollars, 10);
    assert.equal(down.percent, -10);
    assert.equal(changeTone(up.percent), "up");
    assert.equal(changeTone(down.dollars), "down");
    assert.equal(changeTone(flat.percent), "flat");
    assert.equal(changeTone(missing.percent), "flat");
    assert.equal(CHANGE_TONE_COLOR.up, "#089981");
    assert.equal(CHANGE_TONE_COLOR.down, "#F23645");
    assert.equal(formatListChange(up, "percent"), "+10.00%");
    assert.equal(formatListChange(down, "dollars"), "-10.00");
    assert.equal(formatListChange(missing, "percent"), "—");
    assert.equal(readChangeMode({ getItem: () => null }), "percent");
  });
});

describe("ticker list step", () => {
  const symbols = ["NVDA", "TSLA", "AAPL"];

  it("moves to the next and previous row and stops at the ends", () => {
    assert.equal(stepTicker(symbols, "NVDA", 1), "TSLA");
    assert.equal(stepTicker(symbols, "TSLA", 1), "AAPL");
    assert.equal(stepTicker(symbols, "AAPL", 1), null);
    assert.equal(stepTicker(symbols, "AAPL", -1), "TSLA");
    assert.equal(stepTicker(symbols, "NVDA", -1), null);
    assert.equal(stepTicker([], "NVDA", 1), null);
  });

  it("matches tickers ignoring case and enters a list that does not contain the current symbol", () => {
    assert.equal(stepTicker(symbols, "tsla", 1), "AAPL");
    assert.equal(stepTicker(symbols, "SPY", 1), "NVDA");
    assert.equal(stepTicker(symbols, "SPY", -1), "AAPL");
  });
});

describe("default chart symbol", () => {
  it("opens a blank charts page on QQQ and keeps a ticker from the URL", () => {
    assert.equal(resolveChartSymbol(""), "QQQ");
    assert.equal(resolveChartSymbol("   "), "QQQ");
    assert.equal(resolveChartSymbol("spy"), "SPY");
    assert.equal(resolveChartSymbol(" Qqq "), "QQQ");
  });
});

describe("combined book and watchlist", () => {
  it("keeps book order, then watchlist names that are not already in the book", () => {
    const book = [
      { symbol: "NVDA", bucket: ">15%" },
      { symbol: "TSLA", bucket: "5-15%" },
    ];
    const watchlist = [{ symbol: "tsla" }, { symbol: "QQQ" }, { symbol: "AAPL" }];
    const rows = combineBookAndWatchlist(book, watchlist);
    assert.deepEqual(
      rows.map((row) => ({ section: row.section, symbol: row.symbol, bucket: "bucket" in row.row ? row.row.bucket : null })),
      [
        { section: "book", symbol: "NVDA", bucket: ">15%" },
        { section: "book", symbol: "TSLA", bucket: "5-15%" },
        { section: "watchlist", symbol: "QQQ", bucket: null },
        { section: "watchlist", symbol: "AAPL", bucket: null },
      ],
    );
    assert.equal(rows[1]!.row, book[1]);
    const order = combinedChartSymbols(["NVDA", "TSLA"], ["tsla", "QQQ", "AAPL"]);
    assert.deepEqual(order, ["NVDA", "TSLA", "QQQ", "AAPL"]);
    assert.equal(stepTicker(order, "NVDA", 1), "TSLA");
    assert.equal(stepTicker(order, "TSLA", 1), "QQQ");
    assert.equal(stepTicker(order, "AAPL", 1), null);
    assert.equal(stepTicker(order, "QQQ", -1), "TSLA");
    assert.equal(stepTicker(order, "NVDA", -1), null);
  });
});

describe("visible-range volume profile", () => {
  it("bins only the bars inside the logical range and scales the count to the height", () => {
    const bars = Array.from({ length: 300 }, (_, i) => ({
      open: 100 + i,
      high: 130 + i,
      low: 90 + i,
      close: 110 + i,
      volume: 10,
    }));
    const visible = visibleCandleSlice(bars, 40.2, 45.8);
    assert.equal(visible.length, 7);
    assert.equal(visible[0]!.open, 140);
    const profile = volumeProfile(visible, visibleProfileBinCount(640));
    const lows = visible.map((bar) => bar.low);
    const highs = visible.map((bar) => bar.high);
    assert.equal(profile[0]!.low, Math.min(...lows));
    assert.equal(profile[profile.length - 1]!.high, Math.max(...highs));
    assert.ok(profile[0]!.low > bars[0]!.low);
    assert.equal(visibleProfileBinCount(640), 160);
    assert.equal(visibleProfileBinCount(200), 50);
    assert.equal(visibleProfileBinCount(4000), 160);
  });

  it("finishes a 5-minute-sized series without building more than the cap", () => {
    const bars = Array.from({ length: 5000 }, (_, i) => ({
      open: 400 + (i % 20),
      high: 405 + (i % 20),
      low: 395 + (i % 20),
      close: 401 + (i % 20),
      volume: 100,
    }));
    const visible = visibleCandleSlice(bars, 1000, 1400);
    const bins = visibleProfileBinCount(800);
    const started = Date.now();
    const profile = volumeProfile(visible, bins);
    assert.ok(Date.now() - started < 500);
    assert.ok(profile.length <= 160);
    assert.equal(profile.length, bins);
  });
});
