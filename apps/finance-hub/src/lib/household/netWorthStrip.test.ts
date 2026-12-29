import fs from "node:fs";
import path from "node:path";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { loadHouseholdNetWorthStrip } from "./netWorthStrip";

describe("household net worth strip", () => {
  it("counts IRA positions as retirement even when account_bucket is the Schwab default", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(fs.readFileSync(path.join(process.cwd(), "src", "db", "schema.sql"), "utf-8"));
    db.prepare(
      `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'Schwab', 'active')`,
    ).run();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, nickname, account_bucket, type)
       VALUES ('schwab_joint', 'c1', 'Brokerage', 'joint_brokerage', 'brokerage', 'brokerage')`,
    ).run();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, nickname, account_bucket, type)
       VALUES ('schwab_ira', 'c1', 'Schwab', 'c_roth-IRA', 'brokerage', 'ira')`,
    ).run();
    db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('sj', 'schwab_joint', '2026-12-20T00:00:00Z')`).run();
    db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('si', 'schwab_ira', '2026-12-20T00:00:00Z')`).run();
    db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('vti', 'VTI', 'VTI', 'equity')`).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value)
       VALUES ('p1', 'sj', 'vti', 10, 100, 1000)`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value)
       VALUES ('p2', 'si', 'vti', 20, 100, 2000)`,
    ).run();

    const strip = loadHouseholdNetWorthStrip(db, "main", null);
    assert.equal(strip.brokerage, 1000);
    assert.equal(strip.retirement, 2000);
  });
});
