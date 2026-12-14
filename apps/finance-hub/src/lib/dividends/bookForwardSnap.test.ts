import fs from "node:fs";
import path from "node:path";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { isoDateUtc } from "./dates";
import {
  bookForwardInputFingerprint,
  captureBookForwardSnap,
  ensureBookLiveStartedAt,
  hasBookForwardSnapGaps,
  latestBookSnapAsOf,
  loadBookForwardHoldingQuantities,
  needsBookForwardSnapCapture,
  syncBookForwardSnaps,
  upsertBookForwardSnapRow,
} from "./bookForwardSnap";
import { dividendBookHoldingQuantities } from "./schwabDividendBook";
import type { SchwabDividendBookRow } from "./schwabDividendBook";

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  const schemaPath = path.join(process.cwd(), "src", "db", "schema.sql");
  db.exec(fs.readFileSync(schemaPath, "utf-8"));
  return db;
}

describe("bookForwardSnap", () => {
  it("dividendBookHoldingQuantities uses aggregated share counts", () => {
    const rows = [
      {
        symbol: "VTI",
        shares: 15,
        holdingId: "VTI",
        sortOrder: 0,
        displayName: null,
        last: null,
        divYield: 0.02,
        annualDivEst: 2,
        marketValue: 1000,
        nextExDate: null,
        sector: null,
        industry: null,
        avgUnitCost: 100,
        category: "ETF",
        cost: 1500,
        accountsLabel: "A, B",
        accountIds: ["a", "b"],
      },
    ] as SchwabDividendBookRow[];
    const q = dividendBookHoldingQuantities(rows);
    assert.equal(q.length, 1);
    assert.equal(q[0]!.shares, 15);
  });

  it("ensureBookLiveStartedAt creates meta row", () => {
    const db = createTestDb();
    const iso = ensureBookLiveStartedAt(db);
    assert.ok(iso.length > 10);
    const row = db.prepare(`SELECT live_started_at FROM dividend_book_meta WHERE id = 'default'`).get() as {
      live_started_at: string;
    };
    assert.equal(row.live_started_at, iso);
  });

  it("captureBookForwardSnap returns false when no dividend holdings", async () => {
    const db = createTestDb();
    const res = await captureBookForwardSnap(db);
    assert.equal(res.ok, false);
  });

  it("needsBookForwardSnapCapture when no rows exist", () => {
    const db = createTestDb();
    assert.equal(needsBookForwardSnapCapture(db, new Date("2026-05-22T15:00:00Z")), true);
  });

  it("needsBookForwardSnapCapture is false when today already captured", () => {
    const db = createTestDb();
    const now = new Date("2026-05-22T15:00:00Z");
    const today = isoDateUtc(now);
    db.prepare(
      `INSERT INTO dividend_book_forward_snap (as_of, nav_total, dividends_period, status, computed_at) VALUES (?, 1000, 0, 'partial', ?)`,
    ).run(today, now.toISOString());
    assert.equal(needsBookForwardSnapCapture(db, now), false);
    assert.equal(latestBookSnapAsOf(db), today);
  });

  it("hasBookForwardSnapGaps when live start predates stored snaps", () => {
    const db = createTestDb();
    const now = new Date("2026-05-22T15:00:00Z");
    ensureBookLiveStartedAt(db, now);
    db.prepare(
      `INSERT INTO dividend_book_forward_snap (as_of, nav_total, dividends_period, status, computed_at) VALUES ('2026-05-22', 1000, 0, 'partial', ?)`,
    ).run(now.toISOString());
    assert.equal(hasBookForwardSnapGaps(db, now), true);
  });

  it("upsertBookForwardSnapRow does not null-overwrite a stored NAV", () => {
    const db = createTestDb();
    const asOf = "2026-09-02";
    upsertBookForwardSnapRow(db, asOf, 50_000, 12.5, "2026-09-02T14:00:00.000Z", asOf);
    upsertBookForwardSnapRow(db, asOf, null, 12.5, "2026-09-02T20:00:00.000Z", asOf);
    const row = db
      .prepare(`SELECT nav_total AS nav FROM dividend_book_forward_snap WHERE as_of = ?`)
      .get(asOf) as { nav: number | null };
    assert.equal(row.nav, 50_000);
  });

  it("syncBookForwardSnaps returns an empty asOf and writes nothing when no name pays a dividend", async () => {
    const db = createTestDb();
    const now = new Date("2026-12-14T22:27:44Z");
    seedAccount(db, "schwab_g", "snap_old", "2020-01-01T15:00:00Z");
    seedAccount(db, "schwab_g", "snap_new", "2026-12-14T15:00:00Z");
    seedEquity(db, "snap_old", "VTI", 100);
    seedEquity(db, "snap_new", "NODIV", 40);
    db.prepare(
      `INSERT INTO symbol_dividend_payments (symbol, pay_date, amount, captured_at) VALUES ('VTI', '2026-12-14', 1, ?)`,
    ).run(now.toISOString());

    const result = await syncBookForwardSnaps(db, now, { fetchLiveQuotes: false, backfill: true });
    assert.deepEqual(result, { ok: false, asOf: "", backfilled: 0 });
    const n = db.prepare(`SELECT COUNT(*) AS n FROM dividend_book_forward_snap`).get() as { n: number };
    assert.equal(n.n, 0);
    assert.equal(loadBookForwardHoldingQuantities(db).length, 0);
  });

  it("syncBookForwardSnaps records today's asOf from the latest dividend holding", async () => {
    const db = createTestDb();
    const now = new Date("2026-12-14T22:27:44Z");
    seedAccount(db, "schwab_d", "snap_old", "2020-01-01T15:00:00Z");
    seedAccount(db, "schwab_d", "snap_new", "2026-12-14T15:00:00Z");
    seedEquity(db, "snap_old", "VTI", 1000);
    seedEquity(db, "snap_new", "VTI", 10);
    db.prepare(
      `INSERT INTO symbol_dividend_payments (symbol, pay_date, amount, captured_at) VALUES ('VTI', '2026-12-14', 1.5, ?)`,
    ).run(now.toISOString());

    const result = await syncBookForwardSnaps(db, now, { fetchLiveQuotes: false, backfill: true });
    assert.equal(result.ok, true);
    assert.equal(result.asOf, "2026-12-14");
    assert.equal(result.backfilled, 8);
    const row = db
      .prepare(`SELECT dividends_period AS div FROM dividend_book_forward_snap WHERE as_of = '2026-12-14'`)
      .get() as { div: number };
    assert.equal(row.div, 15);
    const again = await syncBookForwardSnaps(db, now, { fetchLiveQuotes: false, backfill: true });
    assert.equal(again.ok, true);
    assert.equal(again.asOf, "2026-12-14");
    assert.equal(again.backfilled, 0);
  });

  it("treats a mutual fund as part of the book even without a payment history", async () => {
    const db = createTestDb();
    const now = new Date("2026-12-14T22:27:44Z");
    seedAccount(db, "schwab_f", "snap_f", "2026-12-14T15:00:00Z");
    db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_FWADX', 'FWADX', 'FWADX', 'other')`).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value, metadata_json) VALUES ('pos_f', 'snap_f', 'sec_FWADX', 8, 10, 80, ?)`,
    ).run(JSON.stringify({ instrument: { assetType: "MUTUAL_FUND" } }));

    const result = await syncBookForwardSnaps(db, now, { fetchLiveQuotes: false, backfill: false });
    assert.equal(result.ok, true);
    assert.equal(result.asOf, "2026-12-14");
    assert.equal(result.backfilled, 0);
  });

  it("bookForwardInputFingerprint changes when the latest snapshot changes", () => {
    const db = createTestDb();
    seedAccount(db, "schwab_fp", "snap_a", "2026-12-01T15:00:00Z");
    const first = bookForwardInputFingerprint(db);
    seedAccount(db, "schwab_fp", "snap_b", "2026-12-14T15:00:00Z");
    const second = bookForwardInputFingerprint(db);
    assert.notEqual(first, second);
    assert.equal(bookForwardInputFingerprint(db), second);
  });
});

function seedAccount(db: Database.Database, accountId: string, snapshotId: string, asOf: string) {
  db.prepare(
    `INSERT OR IGNORE INTO institution_connections (id, type, display_name, status) VALUES ('conn1', 'schwab', 'Test', 'active')`,
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO accounts (id, connection_id, name, type) VALUES (?, 'conn1', ?, 'brokerage')`,
  ).run(accountId, accountId);
  db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES (?, ?, ?)`).run(snapshotId, accountId, asOf);
}

function seedEquity(db: Database.Database, snapshotId: string, symbol: string, qty: number) {
  const secId = `sec_${symbol}`;
  db.prepare(
    `INSERT OR IGNORE INTO securities (id, symbol, name, security_type) VALUES (?, ?, ?, 'equity')`,
  ).run(secId, symbol, symbol);
  db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES (?, ?, ?, ?, 10, 100)`,
  ).run(`pos_${snapshotId}_${symbol}`, snapshotId, secId, qty);
}
