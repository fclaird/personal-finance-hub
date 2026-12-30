import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { parsePhonePush } from "@/lib/phoneCharts/parsePush";
import { loadPhoneCatalysts } from "@/lib/phoneCharts/catalysts";
import { loadPhonePosture, top3ConcentrationPct } from "@/lib/phoneCharts/posture";
import { loadPhoneSnapshot } from "@/lib/phoneCharts/snapshot";
import type { PhonePush } from "@/lib/phoneCharts/protocol";

const ACCOUNT = "schwab_privacy1";
const DOLLARS = 123456.78;

function memoryDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(fs.readFileSync(path.join(process.cwd(), "src", "db", "schema.sql"), "utf-8"));
  db.prepare(`INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'S', 'active')`).run();
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES (?, 'c1', 'Brokerage', 'brokerage', 'brokerage')`,
  ).run(ACCOUNT);
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_ira', 'c1', 'IRA', 'retirement', 'ira')`,
  ).run();
  db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('snap_b', ?, '2026-12-16T15:00:00Z')`).run(ACCOUNT);
  db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('snap_ira', 'schwab_ira', '2026-12-16T15:00:00Z')`).run();
  db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_pltr', 'PLTR', 'Palantir', 'equity')`).run();
  db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_cash', 'CASH', 'Cash', 'cash')`).run();
  db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_vti', 'VTI', 'Vanguard Total', 'fund')`).run();
  db.prepare(
    `INSERT INTO securities (id, symbol, name, security_type, option_type, expiration_date, strike_price)
     VALUES ('sec_sc', 'PLTR  270116C00120000', 'PLTR call', 'option', 'C', '2027-01-16', 120)`,
  ).run();
  db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p_pltr', 'snap_b', 'sec_pltr', 10, 50, 500)`,
  ).run();
  db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p_cash', 'snap_b', 'sec_cash', 1, ${DOLLARS}, ${DOLLARS})`,
  ).run();
  db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p_vti', 'snap_ira', 'sec_vti', 4, 200, 800)`,
  ).run();
  db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p_sc', 'snap_b', 'sec_sc', -1, 3, -300)`,
  ).run();
  db.prepare(`INSERT INTO option_greeks (id, position_id, delta) VALUES ('g_sc', 'p_sc', 0.2)`).run();
  db.prepare(`INSERT INTO price_points (provider, symbol, date, close) VALUES ('schwab', 'PLTR', '2026-12-16', 125)`).run();
  db.prepare(
    `INSERT INTO earnings_events (id, symbol, earnings_date, time_of_day, source) VALUES ('earn_pltr', 'PLTR', '2026-12-22', 'amc', 'finnhub')`,
  ).run();
  db.prepare(
    `INSERT INTO earnings_events (id, symbol, earnings_date, time_of_day, source) VALUES ('earn_spy', 'SPY', '2026-12-22', 'bmo', 'finnhub')`,
  ).run();
  return db;
}

describe("phone household brief push", () => {
  it("carries option expiry, 14-day book catalysts, and percentage-only posture", () => {
    const db = memoryDb();
    const snapshot = loadPhoneSnapshot(db, { flavor: "main", dataMode: "auto", asOf: "2026-12-16T15:00:00.000Z" });
    const pltr = snapshot.book.find((row) => row.symbol === "PLTR");
    assert.ok(pltr);
    assert.equal(pltr.lines[0]?.expiration, "2027-01-16");
    assert.equal(pltr.lines[0]?.price, 120);
    assert.equal(pltr.netDelta, -10);
    assert.deepEqual(snapshot.catalysts, [{ symbol: "PLTR", date: "2026-12-22", timing: "AMC" }]);
    assert.ok(snapshot.posture);
    assert.ok((snapshot.posture?.liquidCashPct ?? 0) > 0);
    assert.ok((snapshot.posture?.retirementPct ?? 0) > 0);
    assert.equal(snapshot.catalysts?.some((row) => row.symbol === "SPY"), false);

    const json = JSON.stringify(snapshot);
    assert.equal(json.includes(ACCOUNT), false);
    assert.equal(json.includes(String(DOLLARS)), false);
    assert.equal(json.includes("123456"), false);
    assert.equal(json.includes("quantity"), false);
    assert.equal(json.includes("accountId"), false);
    assert.equal(json.includes("marketValue"), false);

    const parsed = parsePhonePush({ snapshot, candles: {} } satisfies PhonePush);
    assert.equal(parsed?.snapshot.book.find((row) => row.symbol === "PLTR")?.lines[0]?.expiration, "2027-01-16");
    assert.equal(parsed?.snapshot.catalysts?.[0]?.timing, "AMC");
    assert.equal(parsed?.snapshot.posture?.liquidCashPct, snapshot.posture?.liquidCashPct);
  });

  it("rejects a push that plants dollar balances or share counts on posture", () => {
    const snapshot = {
      asOf: "2026-12-16T15:00:00.000Z",
      book: [{ symbol: "PLTR", bucket: ">15%" as const, share: 0.4, lines: [] }],
      watchlist: [],
      posture: {
        liquidCashPct: 12,
        top3ConcentrationPct: 40,
        equitiesPct: 50,
        cashPct: 12,
        retirementPct: 20,
        plan529Pct: 8,
        cashUsd: DOLLARS,
      },
    };
    assert.equal(parsePhonePush({ snapshot, candles: {} }), null);
    assert.equal(
      parsePhonePush({
        snapshot: {
          asOf: snapshot.asOf,
          book: snapshot.book,
          watchlist: [],
          posture: { ...snapshot.posture, cashUsd: undefined, quantity: 17 },
        },
        candles: {},
      }),
      null,
    );
  });

  it("computes top-3 concentration from book shares and ignores watchlist earnings", () => {
    assert.equal(
      top3ConcentrationPct([
        { symbol: "A", bucket: ">15%", share: 0.2, lines: [] },
        { symbol: "B", bucket: "5-15%", share: 0.15, lines: [] },
        { symbol: "C", bucket: "5-15%", share: 0.1, lines: [] },
        { symbol: "D", bucket: "<2%", share: 0.01, lines: [] },
      ]),
      45,
    );
    const db = memoryDb();
    const catalysts = loadPhoneCatalysts(
      db,
      { book: [{ symbol: "PLTR", bucket: ">15%", lines: [] }] },
      "2026-12-16T15:00:00.000Z",
    );
    assert.deepEqual(catalysts.map((row) => row.symbol), ["PLTR"]);
    const posture = loadPhonePosture(db, {
      flavor: "main",
      dataMode: "auto",
      book: [{ symbol: "PLTR", bucket: ">15%", share: 1, lines: [] }],
    });
    assert.equal(JSON.stringify(posture).includes(String(DOLLARS)), false);
    assert.ok(posture.liquidCashPct > 90);
  });
});
