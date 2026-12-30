import fs from "node:fs";
import path from "node:path";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { lookupSpotNearTrade } from "@/lib/situations/fillDelta";
import { listSituations } from "@/lib/situations/persistSituations";

function createFixture(): Database.Database {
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

  const insertBar = db.prepare(
    `INSERT INTO ohlcv_points (provider, symbol, interval, ts_ms, close) VALUES ('schwab', 'AVGO', '5m', ?, ?)`,
  );
  const start = Date.parse("2026-05-01T14:30:00Z");
  db.transaction(() => {
    for (let i = 0; i < 8_000; i++) insertBar.run(start + i * 300_000, 300 + (i % 40));
  })();
  db.prepare(
    `INSERT INTO ohlcv_points (provider, symbol, interval, ts_ms, close) VALUES ('schwab', 'AVGO', '1d', ?, 320)`,
  ).run(Date.parse("2026-05-29T20:00:00Z"));

  const insertTx = db.prepare(
    `INSERT INTO broker_transactions (
       id, account_id, external_activity_id, trade_date, transaction_type, raw_json,
       symbol, underlying_symbol, asset_type, option_expiration, option_right, option_strike,
       quantity, price, net_amount
     ) VALUES (?, 'schwab_joint', ?, ?, 'TRADE', ?, ?, 'AVGO', 'OPTION', '2026-09-18', 'P', 300, -1, 4.2, 420)`,
  );
  const insertSit = db.prepare(
    `INSERT INTO option_situations (
       id, account_id, underlying_symbol, kind, status, link_status, opened_on, title
     ) VALUES (?, 'schwab_joint', 'AVGO', 'short-put', 'open', 'auto', '2026-06-01', 'AVGO put')`,
  );
  const insertMember = db.prepare(
    `INSERT INTO option_situation_members (situation_id, transaction_id, role) VALUES (?, ?, 'open')`,
  );

  db.transaction(() => {
    for (let i = 0; i < 539; i++) {
      const txId = `tx${i}`;
      const raw = JSON.stringify({ time: "2026-06-01T15:30:00+0000", orderId: i });
      insertTx.run(txId, `e${i}`, "2026-06-01", raw, "AVGO  260918P00300000");
      insertSit.run(`sit${i}`);
      insertMember.run(`sit${i}`, txId);
    }
  })();
  return db;
}

describe("situation list performance", () => {
  it("lists 539 situations with fill deltas in under 5s", () => {
    const db = createFixture();
    const tradeMs = Date.parse("2026-06-01T15:30:00Z");
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) lookupSpotNearTrade(db, "AVGO", tradeMs);
    const spotMs = performance.now() - t0;
    assert.ok(spotMs < 200, `200 indexed spot lookups took ${spotMs.toFixed(1)}ms`);

    const t1 = performance.now();
    const rows = listSituations(db, "main");
    const listMs = performance.now() - t1;
    assert.equal(rows.length, 539);
    assert.ok(rows[0]?.members[0]?.deltaAtFill != null);
    assert.ok(listMs < 5_000, `listSituations took ${listMs.toFixed(1)}ms`);
    db.close();
  });
});
