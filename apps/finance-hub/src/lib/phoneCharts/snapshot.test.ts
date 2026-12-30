import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { strikeMark } from "@/lib/charts/strikeMark";
import { sortBookBySize, sortBySizeBucket } from "@/lib/charts/symbolList";
import { decodeBundle, encodeBundle } from "@/lib/phoneCharts/bundle";
import { parsePhonePush } from "@/lib/phoneCharts/parsePush";
import {
  attachPhoneNetDelta,
  decoratePhoneBook,
  buildPhoneSnapshot,
  loadPhoneSnapshot,
  sizeBucket,
  type ExposureInput,
  type OptionLegInput,
} from "@/lib/phoneCharts/snapshot";
import { equitySymbolsFromLatestSnapshot } from "@/lib/schwab/schwabQuotesPersist";

const ACCOUNT = "schwab_94558855";
const DOLLARS = 987654.32;
const QTY = 17;

describe("phone snapshot", () => {
  it("buckets by share of absolute exposure and sorts the biggest bucket first", async () => {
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
    assert.deepEqual([...keys].sort(), ["asOf", "book", "bucket", "lines", "price", "right", "share", "side", "symbol", "watchlist"]);
    assert.ok((snapshot.book[0]?.share ?? 0) > (snapshot.book[1]?.share ?? 0));

    const parsedShare = parsePhonePush({ snapshot, candles: {} });
    assert.equal(parsedShare?.snapshot.book[0]?.share, snapshot.book[0]?.share);
    const withDelta = parsePhonePush({
      snapshot: { ...snapshot, book: snapshot.book.map((row, i) => (i === 0 ? { ...row, netDelta: -1200 } : row)) },
      candles: {},
    });
    assert.equal(withDelta?.snapshot.book[0]?.netDelta, -1200);
    const legacyBook = snapshot.book.map(({ share: _share, ...row }) => row);
    const legacy = parsePhonePush({ snapshot: { ...snapshot, book: legacyBook }, candles: {} });
    assert.equal(legacy?.snapshot.book[0]?.share, undefined);
    assert.equal(legacy?.snapshot.book[0]?.netDelta, undefined);
    assert.deepEqual(
      sortBookBySize(legacy?.snapshot.book ?? []).map((row) => row.symbol),
      sortBySizeBucket(legacy?.snapshot.book ?? []).map((row) => row.symbol),
    );
    const encoded = await encodeBundle({ snapshot: { ...snapshot, book: legacyBook }, candles: {} });
    assert.ok(encoded.startsWith("gz1:"));
    const decoded = await decodeBundle(encoded);
    assert.equal(decoded.snapshot.book[0]?.share, undefined);
    assert.equal(parsePhonePush(decoded)?.snapshot.book.map((row) => row.symbol).join(), "TSLA,NVDA,AAPL,F");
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

  it("keeps an option-only underlying, ranks it by delta exposure, and still drops a 529 fund", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(fs.readFileSync(path.join(process.cwd(), "src", "db", "schema.sql"), "utf-8"));
    db.prepare(
      `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'S', 'active')`,
    ).run();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_bookmu', 'c1', 'Brokerage', 'brokerage', 'brokerage')`,
    ).run();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('manual_529', 'c1', 'Vanguard 529', '529', 'manual')`,
    ).run();
    db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('snap_b', 'schwab_bookmu', '2026-12-16T15:00:00Z')`).run();
    db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('snap_529', 'manual_529', '2026-12-15T15:00:00Z')`).run();
    db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_aapl', 'AAPL', 'Apple', 'equity')`).run();
    db.prepare(
      `INSERT INTO securities (id, symbol, name, security_type, option_type, expiration_date, strike_price)
       VALUES ('sec_mu', 'MU    261218C00150000', 'MU 2026-12-18 C 150', 'option', 'C', '2026-12-18', 150)`,
    ).run();
    db.prepare(
      `INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_vtsax', 'VTSAX', 'Vanguard Total Stock Market Index Fund', 'fund')`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p_aapl', 'snap_b', 'sec_aapl', 10, 50, 500)`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p_mu', 'snap_b', 'sec_mu', -1, 3, -300)`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p_vtsax', 'snap_529', 'sec_vtsax', 100, 100, 20000)`,
    ).run();
    db.prepare(`INSERT INTO option_greeks (id, position_id, delta) VALUES ('g_mu', 'p_mu', 0.2)`).run();
    db.prepare(`INSERT INTO price_points (provider, symbol, date, close) VALUES ('schwab', 'MU', '2026-12-16', 100)`).run();
    db.prepare(`INSERT INTO chart_watchlist (symbol, position) VALUES ('QQQ', 0), ('IWM', 1)`).run();

    const snapshot = loadPhoneSnapshot(db, { flavor: "main", dataMode: "auto", asOf: "2026-12-16T15:00:00.000Z" });
    const mu = snapshot.book.find((row) => row.symbol === "MU");
    const aapl = snapshot.book.find((row) => row.symbol === "AAPL");
    assert.ok(mu);
    assert.ok(aapl);
    assert.equal(snapshot.book.some((row) => row.symbol === "VTSAX"), false);
    assert.deepEqual(mu.lines, [{ price: 150, right: "C", side: "short", expiration: "2026-12-18" }]);
    assert.equal(mu.netDelta, -20);
    assert.equal(aapl.netDelta, 10);
    assert.ok((mu.share ?? 0) > (aapl.share ?? 0));
    assert.deepEqual(
      sortBookBySize(snapshot.book).map((row) => row.symbol),
      ["MU", "AAPL"],
    );
    assert.deepEqual(snapshot.watchlist, ["QQQ", "IWM"]);
    assert.equal(JSON.stringify(snapshot).includes("schwab_bookmu"), false);
    assert.equal(JSON.stringify(snapshot).includes("quantity"), false);
    assert.deepEqual(equitySymbolsFromLatestSnapshot(db).sort(), ["AAPL", "MU"]);
  });

  it("still lists an option-only underlying when no underlying price is cached", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(fs.readFileSync(path.join(process.cwd(), "src", "db", "schema.sql"), "utf-8"));
    db.prepare(
      `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'S', 'active')`,
    ).run();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_bookmu', 'c1', 'Brokerage', 'brokerage', 'brokerage')`,
    ).run();
    db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('snap_b', 'schwab_bookmu', '2026-12-16T15:00:00Z')`).run();
    db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_aapl', 'AAPL', 'Apple', 'equity')`).run();
    db.prepare(
      `INSERT INTO securities (id, symbol, name, security_type, option_type, expiration_date, strike_price)
       VALUES ('sec_mu', 'MU    261218C00150000', 'MU call', 'option', 'C', '2026-12-18', 150)`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p_aapl', 'snap_b', 'sec_aapl', 10, 50, 500)`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p_mu', 'snap_b', 'sec_mu', -1, 3, -300)`,
    ).run();
    db.prepare(`INSERT INTO option_greeks (id, position_id, delta) VALUES ('g_mu', 'p_mu', 0.2)`).run();

    const snapshot = loadPhoneSnapshot(db, { flavor: "main", dataMode: "auto", asOf: "2026-12-16T15:00:00.000Z" });
    const mu = snapshot.book.find((row) => row.symbol === "MU");
    assert.ok(mu);
    assert.equal(mu.share, 0);
    assert.equal(mu.netDelta, -20);
    assert.deepEqual(mu.lines, [{ price: 150, right: "C", side: "short", expiration: "2026-12-18" }]);
    assert.deepEqual(
      snapshot.book.map((row) => row.symbol),
      ["AAPL", "MU"],
    );
    assert.ok(snapshot.posture);
    assert.equal(JSON.stringify(snapshot.posture).includes("quantity"), false);
    const postureJson = JSON.stringify(snapshot.posture);
    assert.equal(postureJson.includes("500"), false);
    assert.equal(postureJson.includes("20000"), false);
  });

  it("aggregates net delta for covered calls, short puts, and spreads without sending dollars", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(fs.readFileSync(path.join(process.cwd(), "src", "db", "schema.sql"), "utf-8"));
    db.prepare(
      `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'S', 'active')`,
    ).run();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_delta', 'c1', 'Brokerage', 'brokerage', 'brokerage')`,
    ).run();
    db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('snap_d', 'schwab_delta', '2026-12-16T15:00:00Z')`).run();

    const underlyings = [
      ["sec_cover", "COVER"],
      ["sec_puts", "PUTS"],
      ["sec_sprd", "SPRD"],
      ["sec_nakd", "NAKD"],
    ] as const;
    for (const [id, symbol] of underlyings) {
      db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES (?, ?, ?, 'equity')`).run(id, symbol, symbol);
      db.prepare(`INSERT INTO price_points (provider, symbol, date, close) VALUES ('schwab', ?, '2026-12-16', 100)`).run(symbol);
    }
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p_cover', 'snap_d', 'sec_cover', 100, 50, ${DOLLARS})`,
    ).run();

    const options = [
      ["sec_cover_c", "COVER 261218C00110000", "sec_cover", "C", 110, "p_cover_c", -1, 0.4, "g_cover_c"],
      ["sec_puts_p", "PUTS  261218P00090000", "sec_puts", "P", 90, "p_puts_p", -1, -0.25, "g_puts_p"],
      ["sec_sprd_l", "SPRD  261218C00100000", "sec_sprd", "C", 100, "p_sprd_l", 1, 0.55, "g_sprd_l"],
      ["sec_sprd_s", "SPRD  261218C00110000", "sec_sprd", "C", 110, "p_sprd_s", -1, 0.3, "g_sprd_s"],
      ["sec_nakd_c", "NAKD  261218C00105000", "sec_nakd", "C", 105, "p_nakd_c", -1, 0.5, "g_nakd_c"],
    ] as const;
    for (const [secId, symbol, underlyingId, right, strike, posId, qty, delta, greekId] of options) {
      db.prepare(
        `INSERT INTO securities (id, symbol, name, security_type, option_type, expiration_date, strike_price, underlying_security_id)
         VALUES (?, ?, ?, 'option', ?, '2026-12-18', ?, ?)`,
      ).run(secId, symbol, symbol, right, strike, underlyingId);
      db.prepare(
        `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES (?, 'snap_d', ?, ?, 3, ?)`,
      ).run(posId, secId, qty, qty * 300);
      db.prepare(`INSERT INTO option_greeks (id, position_id, delta) VALUES (?, ?, ?)`).run(greekId, posId, delta);
    }

    const snapshot = loadPhoneSnapshot(db, { flavor: "main", dataMode: "auto", asOf: "2026-12-16T15:00:00.000Z" });
    const bySymbol = Object.fromEntries(snapshot.book.map((row) => [row.symbol, row.netDelta]));
    assert.equal(bySymbol.COVER, 60);
    assert.equal(bySymbol.PUTS, 25);
    assert.equal(bySymbol.SPRD, 25);
    assert.equal(bySymbol.NAKD, -50);

    const attached = attachPhoneNetDelta(
      [{ symbol: "COVER", bucket: "5-15%", lines: [] }],
      new Map([["COVER", 60]]),
    );
    assert.equal(attached[0]?.netDelta, 60);

    const json = JSON.stringify(snapshot);
    assert.equal(json.includes(String(DOLLARS)), false);
    assert.equal(json.includes("quantity"), false);
    assert.equal(json.includes("marketValue"), false);
    assert.equal(json.includes("heldShares"), false);
    assert.equal(json.includes("schwab_delta"), false);
    const parsed = parsePhonePush({ snapshot, candles: {} });
    assert.equal(parsed?.snapshot.book.find((row) => row.symbol === "COVER")?.netDelta, 60);
    assert.equal(parsed?.snapshot.book.find((row) => row.symbol === "NAKD")?.netDelta, -50);
  });
});
