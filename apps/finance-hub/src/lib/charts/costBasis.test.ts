import assert from "node:assert/strict";
import { describe, it } from "node:test";

import Database from "better-sqlite3";

import { costBasisLabel, shareWeightedCost } from "@/lib/charts/costBasis";
import { loadStockCostBasis } from "@/lib/charts/costBasisQuery";

const equity = (symbol: string, quantity: number, averagePrice: number | null) => ({
  symbol,
  securityType: "equity",
  quantity,
  averagePrice,
});

describe("share-weighted cost", () => {
  it("averages lots across accounts by shares", () => {
    const basis = shareWeightedCost("SPCX", [
      equity("SPCX", 100, 140),
      equity("spcx", 20, 154.2),
      equity("QQQ", 10, 400),
    ]);
    assert.ok(basis);
    assert.equal(basis.shares, 120);
    assert.equal(basis.price, (100 * 140 + 20 * 154.2) / 120);
    assert.equal(costBasisLabel(basis), `↑ Avg ${basis.price.toFixed(2)} · 120 sh`);
  });

  it("drops a lot that has no cost and does not invent a price", () => {
    const basis = shareWeightedCost("PLTR", [
      equity("PLTR", 80, 12),
      equity("PLTR", 40, null),
      { symbol: "PLTR", securityType: "equity", quantity: 10, averagePrice: Number.NaN },
    ]);
    assert.deepEqual(basis, { price: 12, shares: 80 });
    assert.equal(shareWeightedCost("PLTR", [equity("PLTR", 10, null)]), null);
  });

  it("draws nothing when the ticker is not held", () => {
    assert.equal(shareWeightedCost("SPCX", []), null);
    assert.equal(shareWeightedCost("SPCX", [equity("SPCX", 0, 10)]), null);
    assert.equal(
      shareWeightedCost("SPCX", [{ symbol: "SPCX  261218C00140000", securityType: "option", quantity: 2, averagePrice: 3 }]),
      null,
    );
  });

  it("skips the line when the stock is net short", () => {
    assert.equal(shareWeightedCost("SPCX", [equity("SPCX", -120, 142.37)]), null);
    assert.equal(
      shareWeightedCost("SPCX", [equity("SPCX", 10, 20), equity("SPCX", -40, 18)]),
      null,
    );
  });

  it("reads the latest snapshot and prefers metadata averagePrice", () => {
    const db = new Database(":memory:");
    db.exec(`
      CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT);
      CREATE TABLE holding_snapshots (id TEXT PRIMARY KEY, account_id TEXT, as_of TEXT);
      CREATE TABLE securities (id TEXT PRIMARY KEY, symbol TEXT, security_type TEXT);
      CREATE TABLE positions (
        id TEXT PRIMARY KEY, snapshot_id TEXT, security_id TEXT,
        quantity REAL, price REAL, metadata_json TEXT
      );
    `);
    db.prepare(`INSERT INTO accounts (id, name) VALUES ('schwab_a', 'Broker A'), ('schwab_b', 'Broker B')`).run();
    db.prepare(
      `INSERT INTO holding_snapshots (id, account_id, as_of) VALUES
        ('old', 'schwab_a', '2026-01-01'),
        ('new-a', 'schwab_a', '2026-11-01'),
        ('new-b', 'schwab_b', '2026-11-02')`,
    ).run();
    db.prepare(
      `INSERT INTO securities (id, symbol, security_type) VALUES
        ('eq', 'SPCX', 'equity'),
        ('fund', 'QQQ', 'fund'),
        ('opt', 'SPCX  261218C00140000', 'option')`,
    ).run();
    const insert = db.prepare(
      `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, metadata_json) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    insert.run("stale", "old", "eq", 500, 1, JSON.stringify({ averagePrice: 1 }));
    insert.run("a", "new-a", "eq", 100, 88, JSON.stringify({ averagePrice: 140 }));
    insert.run("b", "new-b", "eq", 20, 154.2, null);
    insert.run("missing", "new-a", "eq", 40, null, "{}");
    insert.run("qqq", "new-a", "fund", 5, 400, null);
    insert.run("call", "new-a", "opt", 3, 2, JSON.stringify({ averagePrice: 2 }));
    const basis = loadStockCostBasis(db, "SPCX", "main", "auto");
    assert.ok(basis);
    assert.equal(basis.shares, 120);
    assert.equal(basis.price, (100 * 140 + 20 * 154.2) / 120);
    assert.deepEqual(loadStockCostBasis(db, "QQQ", "main", "auto"), { price: 400, shares: 5 });
    assert.equal(loadStockCostBasis(db, "NONE", "main", "auto"), null);
  });
});
