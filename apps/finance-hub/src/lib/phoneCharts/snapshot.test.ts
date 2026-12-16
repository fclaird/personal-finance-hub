import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { strikeMark } from "@/lib/charts/strikeMark";
import { sortBySizeBucket } from "@/lib/charts/symbolList";

import { decoratePhoneBook, buildPhoneSnapshot, sizeBucket, type ExposureInput, type OptionLegInput } from "@/lib/phoneCharts/snapshot";
import { parsePhonePush } from "@/lib/phoneCharts/parsePush";

const ACCOUNT = "schwab_94558855";
const DOLLARS = 987654.32;
const QTY = 17;

describe("phone snapshot", () => {
  it("buckets by share of absolute exposure and sorts the biggest bucket first", () => {
    assert.equal(sizeBucket(0.019), "<2%");
    assert.equal(sizeBucket(0.02), "2-5%");
    assert.equal(sizeBucket(0.049), "2-5%");
    assert.equal(sizeBucket(0.05), "5-15%");
    assert.equal(sizeBucket(0.15), "5-15%");
    assert.equal(sizeBucket(0.1501), ">15%");

    const tsla = Object.assign({ symbol: "TSLA", spotMarketValue: 80000, syntheticMarketValue: 20000 } as ExposureInput, {
      accountId: ACCOUNT,
      quantity: QTY,
      marketValue: DOLLARS,
    });
    const shortCall = Object.assign({ underlying: "TSLA", strike: 250, right: "C" as const, quantity: -QTY } as OptionLegInput, {
      accountId: ACCOUNT,
      marketValue: DOLLARS,
    });
    const snapshot = buildPhoneSnapshot({
      asOf: "2026-12-09T15:00:00.000Z",
      exposure: [
        { symbol: "F", spotMarketValue: 1000, syntheticMarketValue: 0 },
        { symbol: "nvda", spotMarketValue: 10000, syntheticMarketValue: 0 },
        { symbol: "AAPL", spotMarketValue: 3000, syntheticMarketValue: 0 },
        tsla,
      ],
      legs: [
        shortCall,
        { underlying: "TSLA", strike: 200, right: "P", quantity: QTY },
        { underlying: "TSLA", strike: 180, right: "C", quantity: 4 },
        { underlying: "TSLA", strike: 180, right: "C", quantity: -4 },
        { underlying: "NVDA", strike: 100, right: "P", quantity: -2 },
      ],
      watchlist: ["spy", "AAPL", "", "SPY"],
    });

    assert.deepEqual(
      snapshot.book.map((row) => row.symbol),
      ["TSLA", "NVDA", "AAPL", "F"],
    );
    assert.deepEqual(
      snapshot.book.map((row) => row.bucket),
      [">15%", "5-15%", "2-5%", "<2%"],
    );
    assert.deepEqual(sortBySizeBucket(snapshot.book).map((row) => row.symbol), ["TSLA", "NVDA", "AAPL", "F"]);
    assert.deepEqual(snapshot.watchlist, ["SPY", "AAPL"]);

    const tslaRow = snapshot.book[0]!;
    assert.deepEqual(tslaRow.lines, [
      { price: 200, right: "P", side: "long" },
      { price: 250, right: "C", side: "short" },
    ]);
    assert.equal(strikeMark("C", -1).color, "#F23645");
    assert.equal(strikeMark("C", -1).label, "↓ C");
    assert.equal(strikeMark("P", 1).color, "#089981");
    assert.equal(strikeMark("P", -1).arrow, "up");

    const planted = {
      ...snapshot,
      leak: { accountId: ACCOUNT, quantity: QTY, spotMarketValue: DOLLARS },
    };
    const json = JSON.stringify(snapshot);
    assert.equal(json.includes(ACCOUNT), false);
    assert.equal(json.includes(String(DOLLARS)), false);
    assert.equal(json.includes(String(QTY)), false);
    assert.equal(json.includes("80000"), false);
    assert.equal(json.includes("20000"), false);
    assert.equal(json.includes("quantity"), false);
    assert.equal(JSON.stringify(planted).includes(ACCOUNT), true);

    const keys = new Set<string>();
    const walk = (value: unknown) => {
      if (Array.isArray(value)) {
        value.forEach(walk);
        return;
      }
      if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
          keys.add(key);
          walk(child);
        }
      }
    };
    walk(snapshot);
    assert.deepEqual([...keys].sort(), ["asOf", "book", "bucket", "lines", "price", "right", "side", "symbol", "watchlist"]);
  });

  it("drops a symbol whose exposure nets to zero and ignores an account field on the input", () => {
    const snapshot = buildPhoneSnapshot({
      asOf: "2026-12-09T15:00:00.000Z",
      exposure: [
        { symbol: "CASH", spotMarketValue: 50, syntheticMarketValue: 0 },
        { symbol: "ZERO", spotMarketValue: 10, syntheticMarketValue: -10 },
        { symbol: "AMD", spotMarketValue: 5, syntheticMarketValue: 0 },
      ],
      legs: [],
      watchlist: [ACCOUNT],
    });
    assert.deepEqual(snapshot.book.map((row) => row.symbol), ["AMD"]);
    assert.deepEqual(snapshot.watchlist, []);
    assert.equal(JSON.stringify(snapshot).includes(ACCOUNT), false);
  });

  it("drops a 529-only fund from the book and adds an average-cost price without a share count", () => {
    const snapshot = buildPhoneSnapshot({
      asOf: "2026-12-09T15:00:00.000Z",
      exposure: [
        { symbol: "VTSAX", spotMarketValue: 8000, syntheticMarketValue: 0 },
        { symbol: "AAPL", spotMarketValue: 2000, syntheticMarketValue: 0 },
      ],
      legs: [{ underlying: "AAPL", strike: 200, right: "C", quantity: 1 }],
      watchlist: ["VTSAX"],
    });
    const book = decoratePhoneBook(snapshot.book, new Set(["VTSAX"]), new Map([["AAPL", 142.37]]));
    assert.deepEqual(
      book.map((row) => row.symbol),
      ["AAPL"],
    );
    assert.deepEqual(book[0]!.cost, { price: 142.37 });
    assert.equal(snapshot.watchlist.includes("VTSAX"), true);
    const parsed = parsePhonePush({ snapshot: { ...snapshot, book }, candles: {} });
    assert.equal(parsed?.snapshot.book[0]?.cost?.price, 142.37);
    assert.equal(JSON.stringify(parsed).includes("shares"), false);
    assert.equal(parsePhonePush({ snapshot: { ...snapshot, book: [{ ...book[0], shares: 120 }] }, candles: {} }), null);
  });
});
