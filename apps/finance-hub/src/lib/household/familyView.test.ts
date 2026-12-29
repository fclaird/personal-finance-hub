import fs from "node:fs";
import path from "node:path";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { loadFamilyView } from "@/lib/household/familyView";
import { PEYTON_ACCOUNT_ID, RORIE_ACCOUNT_ID } from "@/lib/flavors/registry";

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(fs.readFileSync(path.join(process.cwd(), "src", "db", "schema.sql"), "utf-8"));
  db.prepare(
    `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'Schwab', 'active')`,
  ).run();
  db.prepare(
    `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c2', 'manual', 'Manual', 'active')`,
  ).run();
  return db;
}

describe("family view", () => {
  it("returns Rorie, Peyton, and the Vanguard 529 with confirmed account IDs", () => {
    const db = createTestDb();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, nickname, account_bucket, type)
       VALUES (?, 'c1', 'Rorie', 'rorie', 'brokerage', 'brokerage')`,
    ).run(RORIE_ACCOUNT_ID);
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, nickname, account_bucket, type)
       VALUES (?, 'c1', 'Peyton', 'peyton', 'brokerage', 'brokerage')`,
    ).run(PEYTON_ACCOUNT_ID);
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, nickname, account_bucket, type)
       VALUES ('manual_vanguard_529', 'c2', 'Vanguard 529', '529', '529', 'manual')`,
    ).run();
    db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('sr', ?, '2026-12-20T00:00:00Z')`).run(
      RORIE_ACCOUNT_ID,
    );
    db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('sp', ?, '2026-12-21T00:00:00Z')`).run(
      PEYTON_ACCOUNT_ID,
    );
    db.prepare(
      `INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('s5', 'manual_vanguard_529', '2026-12-22T00:00:00Z')`,
    ).run();
    db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('cash', 'CASH', 'Cash', 'cash')`).run();
    db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('vti', 'VTI', 'VTI', 'fund')`).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, market_value) VALUES ('pr1', 'sr', 'cash', 100, 100)`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, market_value) VALUES ('pr2', 'sr', 'vti', 2, 400)`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, market_value) VALUES ('pp1', 'sp', 'cash', 50, 50)`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, market_value) VALUES ('p5', 's5', 'vti', 3, 300)`,
    ).run();

    const sleeves = loadFamilyView(db);
    assert.equal(sleeves.length, 3);
    assert.equal(sleeves[0]?.accountId, "schwab_94558855");
    assert.equal(sleeves[1]?.accountId, "schwab_50138076");
    assert.equal(sleeves[0]?.totalValue, 500);
    assert.equal(sleeves[0]?.cash, 100);
    assert.equal(sleeves[0]?.asOf, "2026-12-20T00:00:00Z");
    assert.equal(sleeves[1]?.totalValue, 50);
    assert.equal(sleeves[2]?.accountId, "manual_vanguard_529");
    assert.equal(sleeves[2]?.totalValue, 300);
    assert.ok(sleeves[0]?.flavorHref?.includes("rorie"));
    assert.ok(sleeves[1]?.flavorHref?.includes("peyton"));
  });
});
