import fs from "node:fs";
import path from "node:path";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { loadExternalCashFlows, netHouseholdFlows } from "./cashFlowReturnsQuery";

function createTestDb(): Database.Database {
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
     VALUES ('schwab_ira', 'c1', 'IRA', 'c_trad-IRA', 'brokerage', 'ira')`,
  ).run();
  return db;
}

describe("external cash-flow derivation", () => {
  it("nets same-day opposite household transfers", () => {
    const flows = netHouseholdFlows([
      { accountId: "schwab_joint", date: "2026-06-01", amount: -25_000 },
      { accountId: "schwab_ira", date: "2026-06-01", amount: 25_000 },
      { accountId: "schwab_joint", date: "2026-06-02", amount: 10_000 },
    ]);
    assert.deepEqual(flows, [{ date: "2026-06-02", amount: 10_000 }]);
  });

  it("does not treat option-assignment cash notionals as external flows", () => {
    const db = createTestDb();
    db.prepare(
      `INSERT INTO account_value_points (account_id, as_of, equity_value, cash_value, source)
       VALUES ('schwab_joint', '2026-05-26T20:00:00Z', 4000000, 200000, 'schwab_balances')`,
    ).run();
    db.prepare(
      `INSERT INTO account_value_points (account_id, as_of, equity_value, cash_value, source)
       VALUES ('schwab_joint', '2026-05-27T20:00:00Z', 3980000, -48914429.53, 'schwab_balances')`,
    ).run();
    db.prepare(
      `INSERT INTO account_value_points (account_id, as_of, equity_value, cash_value, source)
       VALUES ('schwab_joint', '2026-06-04T20:00:00Z', 3950000, -99811353.53, 'schwab_balances')`,
    ).run();
    db.prepare(
      `INSERT INTO account_value_points (account_id, as_of, equity_value, cash_value, source)
       VALUES ('schwab_joint', '2026-06-12T20:00:00Z', 3970000, -33911161.53, 'schwab_balances')`,
    ).run();

    const loaded = loadExternalCashFlows(db, "main", "2026-05-26", "2026-06-12");
    assert.equal(
      loaded.flows.some((flow) => Math.abs(flow.amount) > 1_000_000),
      false,
    );
  });

  it("keeps a true ACH deposit after trade cash is removed", () => {
    const db = createTestDb();
    db.prepare(
      `INSERT INTO account_value_points (account_id, as_of, equity_value, cash_value, source)
       VALUES ('schwab_joint', '2026-06-01T20:00:00Z', 4000000, 100000, 'schwab_balances')`,
    ).run();
    db.prepare(
      `INSERT INTO account_value_points (account_id, as_of, equity_value, cash_value, source)
       VALUES ('schwab_joint', '2026-06-02T20:00:00Z', 4050000, 150000, 'schwab_balances')`,
    ).run();
    db.prepare(
      `INSERT INTO broker_transactions (
         id, account_id, external_activity_id, trade_date, transaction_type, net_amount, raw_json
       ) VALUES ('t1', 'schwab_joint', 'a1', '2026-06-02', 'ACH_RECEIPT', 50000, '{}')`,
    ).run();

    const loaded = loadExternalCashFlows(db, "main", "2026-06-01", "2026-06-02");
    assert.equal(loaded.historyPresent, true);
    assert.deepEqual(loaded.flows, [{ date: "2026-06-02", amount: 50000 }]);
  });
});
