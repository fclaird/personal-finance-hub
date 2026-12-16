import fs from "node:fs";
import path from "node:path";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import {
  BOOK_FORWARD_EMPTY_BACKOFF_MS,
  bookForwardSchedulerRunsForTests,
  maybeSyncBookForwardSnapsOnSchedulerTick,
  resetBookForwardSnapSchedulerForTests,
  shouldSkipBookForwardSnapTick,
} from "./bookForwardSnapScheduler";

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  const schemaPath = path.join(process.cwd(), "src", "db", "schema.sql");
  db.exec(fs.readFileSync(schemaPath, "utf-8"));
  return db;
}

function seedGrowthBook(db: Database.Database) {
  db.prepare(
    `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('conn1', 'schwab', 'Test', 'active')`,
  ).run();
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, type) VALUES ('schwab_g', 'conn1', 'Brokerage', 'brokerage')`,
  ).run();
  db.prepare(
    `INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('snap_g', 'schwab_g', '2026-12-14T15:00:00Z')`,
  ).run();
  db.prepare(
    `INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_NODIV', 'NODIV', 'NODIV', 'equity')`,
  ).run();
  db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('pos_g', 'snap_g', 'sec_NODIV', 12, 20, 240)`,
  ).run();
}

describe("bookForwardSnap scheduler", () => {
  it("skips once today's snap exists and there are no gaps", () => {
    assert.equal(
      shouldSkipBookForwardSnapTick({
        needsToday: false,
        hasGaps: false,
        alreadyRanToday: true,
        fingerprint: "schwab_a:snap",
        rememberedFingerprint: undefined,
        nowMs: 0,
        emptyUntilMs: undefined,
      }),
      true,
    );
    assert.equal(
      shouldSkipBookForwardSnapTick({
        needsToday: true,
        hasGaps: false,
        alreadyRanToday: false,
        fingerprint: "schwab_a:snap",
        rememberedFingerprint: undefined,
        nowMs: 0,
        emptyUntilMs: undefined,
      }),
      false,
    );
  });

  it("backs off an empty book until inputs change or the window elapses", () => {
    const nowMs = Date.parse("2026-12-14T22:27:44Z");
    const base = {
      needsToday: true,
      hasGaps: false,
      alreadyRanToday: true,
      fingerprint: "schwab_g:snap_g",
      rememberedFingerprint: "schwab_g:snap_g",
      emptyUntilMs: nowMs + BOOK_FORWARD_EMPTY_BACKOFF_MS,
    };
    assert.equal(shouldSkipBookForwardSnapTick({ ...base, nowMs: nowMs + 60_000 }), true);
    assert.equal(
      shouldSkipBookForwardSnapTick({ ...base, nowMs: nowMs + 60_000, fingerprint: "schwab_g:snap_new" }),
      false,
    );
    assert.equal(
      shouldSkipBookForwardSnapTick({ ...base, nowMs: nowMs + BOOK_FORWARD_EMPTY_BACKOFF_MS + 1 }),
      false,
    );
  });

  it("does not repeat an empty-asOf sync on the next tick", async () => {
    resetBookForwardSnapSchedulerForTests();
    const db = createTestDb();
    seedGrowthBook(db);
    const now = new Date("2026-12-14T22:27:44Z");
    await maybeSyncBookForwardSnapsOnSchedulerTick(now, db);
    assert.equal(bookForwardSchedulerRunsForTests(), 1);
    const n = db.prepare(`SELECT COUNT(*) AS n FROM dividend_book_forward_snap`).get() as { n: number };
    assert.equal(n.n, 0);

    await maybeSyncBookForwardSnapsOnSchedulerTick(new Date(now.getTime() + 60_000), db);
    assert.equal(bookForwardSchedulerRunsForTests(), 1);

    db.prepare(
      `INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('snap_vti', 'schwab_g', '2026-12-14T21:00:00Z')`,
    ).run();
    db.prepare(
      `INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_VTI', 'VTI', 'VTI', 'equity')`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('pos_vti', 'snap_vti', 'sec_VTI', 4, 100, 400)`,
    ).run();
    db.prepare(
      `INSERT INTO symbol_dividend_payments (symbol, pay_date, amount, captured_at) VALUES ('VTI', '2026-12-14', 1, ?)`,
    ).run(now.toISOString());

    await maybeSyncBookForwardSnapsOnSchedulerTick(new Date(now.getTime() + 120_000), db);
    assert.equal(bookForwardSchedulerRunsForTests(), 2);
    const row = db.prepare(`SELECT as_of AS asOf FROM dividend_book_forward_snap WHERE as_of = '2026-12-14'`).get() as
      | { asOf: string }
      | undefined;
    assert.equal(row?.asOf, "2026-12-14");
  });
});
