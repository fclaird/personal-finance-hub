import fs from "node:fs";
import path from "node:path";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { dividendAccountWhereSql, loadLatestSchwabPositionRows } from "@/lib/dividends/schwabDividendBook";
import { loadPostedDividendIncome } from "@/lib/dividends/postedIncome";
import { exDivEarlyAssignmentWarning } from "@/lib/dividends/exDivAssignment";
import { projectTwelveMonthIncome } from "@/lib/dividends/incomeProjection";
import { taxBucketFromAccount } from "@/lib/tax/taxScope";

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(fs.readFileSync(path.join(process.cwd(), "src", "db", "schema.sql"), "utf-8"));
  return db;
}

describe("dividend tax split and 529 inclusion", () => {
  it("includes a manual Vanguard 529 on the main dividend book", () => {
    const db = createTestDb();
    db.prepare(
      `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'Schwab', 'active')`,
    ).run();
    db.prepare(
      `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c2', 'manual', 'Manual', 'active')`,
    ).run();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, nickname, account_bucket, type)
       VALUES ('schwab_tax', 'c1', 'Brokerage', 'joint_brokerage', 'brokerage', 'brokerage')`,
    ).run();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, nickname, account_bucket, type)
       VALUES ('manual_vanguard_529', 'c2', 'Vanguard 529', '529', '529', 'manual')`,
    ).run();
    db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('s1', 'schwab_tax', '2026-12-01T00:00:00Z')`).run();
    db.prepare(
      `INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('s2', 'manual_vanguard_529', '2026-12-01T00:00:00Z')`,
    ).run();
    db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_vti', 'VTI', 'VTI', 'fund')`).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p1', 's1', 'sec_vti', 10, 100, 1000)`,
    ).run();
    db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('p2', 's2', 'sec_vti', 4, 100, 400)`,
    ).run();

    const rows = loadLatestSchwabPositionRows(db, "main");
    assert.ok(rows.some((row) => row.accountId === "manual_vanguard_529"));
    assert.match(dividendAccountWhereSql("main"), /manual_%/);
    assert.equal(taxBucketFromAccount("Vanguard 529", "529", "529"), "tax_sheltered");
    assert.equal(taxBucketFromAccount("Brokerage", "joint_brokerage", "brokerage"), "taxable");
  });

  it("sums posted dividend cash by tax bucket", () => {
    const db = createTestDb();
    db.prepare(
      `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'Schwab', 'active')`,
    ).run();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, nickname, account_bucket, type)
       VALUES ('schwab_tax', 'c1', 'Brokerage', 'joint_brokerage', 'brokerage', 'brokerage')`,
    ).run();
    db.prepare(
      `INSERT INTO accounts (id, connection_id, name, nickname, account_bucket, type)
       VALUES ('schwab_ira', 'c1', 'IRA', 'IRA', 'retirement', 'ira')`,
    ).run();
    db.prepare(
      `INSERT INTO broker_transactions (
         id, account_id, external_activity_id, trade_date, transaction_type, raw_json, net_amount, leg_count
       ) VALUES ('d1', 'schwab_tax', 'e1', '2026-06-01', 'DIVIDEND_OR_INTEREST', '{}', 120, 1)`,
    ).run();
    db.prepare(
      `INSERT INTO broker_transactions (
         id, account_id, external_activity_id, trade_date, transaction_type, raw_json, net_amount, leg_count
       ) VALUES ('d2', 'schwab_ira', 'e2', '2026-06-02', 'DIVIDEND_OR_INTEREST', '{}', 80, 1)`,
    ).run();
    const posted = loadPostedDividendIncome(db, "main", "2026-12-29");
    assert.equal(posted.taxableYtd, 120);
    assert.equal(posted.shelteredYtd, 80);
    assert.equal(posted.ytdTotal, 200);
  });
});

describe("ex-div assignment and income projection", () => {
  it("warns when an ITM short call has extrinsic below the dividend", () => {
    const warning = exDivEarlyAssignmentWarning({
      symbol: "AAPL  261218C00150000",
      underlying: "AAPL",
      quantity: -1,
      strike: 150,
      spot: 160,
      mark: 10.4,
      expiration: "2026-12-18",
      nextExDate: "2026-12-10",
      dividendPerShare: 0.5,
    });
    assert.ok(warning);
    assert.equal(warning?.itm, true);
    assert.ok((warning?.extrinsic ?? 1) < 0.5);
  });

  it("projects 12 months of taxable vs retirement income", () => {
    const bars = projectTwelveMonthIncome(
      [
        { annualUsd: 1200, taxBucket: "taxable" },
        { annualUsd: 600, taxBucket: "tax_sheltered" },
      ],
      "2026-12-29",
    );
    assert.equal(bars.taxableAnnual, 1200);
    assert.equal(bars.shelteredAnnual, 600);
    assert.equal(bars.months.length, 12);
    assert.equal(bars.months[0]?.taxable, 100);
  });
});
