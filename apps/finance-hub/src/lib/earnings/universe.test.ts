import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { getEarningsSymbolUniverse } from "@/lib/earnings/universe";
import { householdExposureForSymbol, shortOptionThroughEarnings } from "@/lib/earnings/householdRadar";

function seedDb() {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT, nickname TEXT, account_bucket TEXT);
    CREATE TABLE holding_snapshots (id TEXT PRIMARY KEY, account_id TEXT, as_of TEXT);
    CREATE TABLE securities (id TEXT PRIMARY KEY, symbol TEXT, security_type TEXT, underlying_security_id TEXT);
    CREATE TABLE positions (id TEXT PRIMARY KEY, snapshot_id TEXT, security_id TEXT, quantity REAL, market_value REAL, price REAL);
    CREATE TABLE watchlists (id TEXT PRIMARY KEY, name TEXT, created_at TEXT);
    CREATE TABLE watchlist_items (watchlist_id TEXT, symbol TEXT, PRIMARY KEY (watchlist_id, symbol));
  `);
  db.prepare(`INSERT INTO accounts (id, name, nickname, account_bucket) VALUES ('schwab_tax', 'Taxable', 'Brokerage', 'brokerage')`).run();
  db.prepare(`INSERT INTO accounts (id, name, nickname, account_bucket) VALUES ('manual_vanguard_529', 'vanguard 529', 'vanguard 529', '529')`).run();
  db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('s_old', 'schwab_tax', '2026-01-01T00:00:00Z')`).run();
  db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('s_tax', 'schwab_tax', '2026-12-01T00:00:00Z')`).run();
  db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('s_529', 'manual_vanguard_529', '2026-11-15T00:00:00Z')`).run();
  db.prepare(`INSERT INTO securities (id, symbol, security_type, underlying_security_id) VALUES ('eq_aapl', 'AAPL', 'equity', NULL)`).run();
  db.prepare(`INSERT INTO securities (id, symbol, security_type, underlying_security_id) VALUES ('eq_vti', 'VTI', 'equity', NULL)`).run();
  db.prepare(`INSERT INTO securities (id, symbol, security_type, underlying_security_id) VALUES ('eq_pltr', 'PLTR', 'equity', NULL)`).run();
  db.prepare(`INSERT INTO securities (id, symbol, security_type, underlying_security_id) VALUES ('opt_pltr', 'PLTR  270117C00200000', 'option', 'eq_pltr')`).run();
  db.prepare(`INSERT INTO securities (id, symbol, security_type, underlying_security_id) VALUES ('eq_old', 'OLD', 'equity', NULL)`).run();
  db.prepare(`INSERT INTO positions (id, snapshot_id, security_id, quantity, market_value, price) VALUES ('p_old', 's_old', 'eq_old', 1, 10, 10)`).run();
  db.prepare(`INSERT INTO positions (id, snapshot_id, security_id, quantity, market_value, price) VALUES ('p_aapl', 's_tax', 'eq_aapl', 10, 2000, 200)`).run();
  db.prepare(`INSERT INTO positions (id, snapshot_id, security_id, quantity, market_value, price) VALUES ('p_opt', 's_tax', 'opt_pltr', -2, -400, 2)`).run();
  db.prepare(`INSERT INTO positions (id, snapshot_id, security_id, quantity, market_value, price) VALUES ('p_vti', 's_529', 'eq_vti', 5, 1000, 200)`).run();
  db.prepare(`INSERT INTO watchlists (id, name, created_at) VALUES ('wl1', 'Radar', '2026-12-01')`).run();
  db.prepare(`INSERT INTO watchlist_items (watchlist_id, symbol) VALUES ('wl1', 'NVDA')`).run();
  return db;
}

describe("earnings household universe", () => {
  it("uses the latest snapshot per account, option underlyings, 529s, and watchlists", () => {
    const db = seedDb();
    const symbols = getEarningsSymbolUniverse(80, db);
    assert.equal(symbols.includes("AAPL"), true);
    assert.equal(symbols.includes("PLTR"), true);
    assert.equal(symbols.includes("VTI"), true);
    assert.equal(symbols.includes("NVDA"), true);
    assert.equal(symbols.includes("OLD"), false);
  });

  it("flags a short option that expires on or after earnings", () => {
    assert.equal(
      shortOptionThroughEarnings(
        [{ quantity: -1, delta: -0.3, expiration: "2027-01-17", right: "C" }],
        "2026-12-15",
      ),
      true,
    );
    assert.equal(
      shortOptionThroughEarnings(
        [{ quantity: -1, delta: -0.3, expiration: "2026-12-01", right: "P" }],
        "2026-12-15",
      ),
      false,
    );
    const exposure = householdExposureForSymbol(
      "PLTR",
      "2026-12-15",
      { shares: 100, marketValue: 5000 },
      [{ quantity: -2, delta: 0.4, expiration: "2027-01-17", right: "C" }],
      20000,
    );
    assert.equal(exposure.shortOptionThroughEarnings, true);
    assert.equal(exposure.openOptionContracts, 2);
    assert.equal(exposure.marketValuePct, 0.25);
  });
});
