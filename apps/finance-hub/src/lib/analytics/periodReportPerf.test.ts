import fs from "node:fs";
import path from "node:path";

import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";

import { computePeriodReport, realizedTradesCsv } from "@/lib/analytics/periodReport";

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
  db.prepare(
    `INSERT INTO price_points (provider, symbol, date, close) VALUES ('schwab', 'SPY', '2026-12-28', 500)`,
  ).run();
  db.prepare(
    `INSERT INTO price_points (provider, symbol, date, close) VALUES ('schwab', 'QQQ', '2026-12-28', 400)`,
  ).run();

  const insert = db.prepare(
    `INSERT INTO broker_transactions (
       id, account_id, external_activity_id, trade_date, transaction_type, description, net_amount, raw_json,
       symbol, asset_type, instruction, position_effect, quantity, price, leg_count
     ) VALUES (?, 'schwab_joint', ?, ?, 'TRADE', 'buy', -1000, ?, 'AAPL', 'EQUITY', ?, ?, ?, ?, 1)`,
  );
  db.transaction(() => {
    for (let i = 0; i < 12_000; i++) {
      const opening = i % 2 === 0;
      const day = String((i % 27) + 1).padStart(2, "0");
      const month = String((i % 12) + 1).padStart(2, "0");
      const raw = JSON.stringify({
        time: `2026-${month}-${day}T15:00:00+0000`,
        transactionItem: [
          {
            instruction: opening ? "BUY" : "SELL",
            positionEffect: opening ? "OPENING" : "CLOSING",
            amount: 10,
            price: opening ? 100 : 110,
            cost: opening ? -1000 : 1100,
            instrument: { symbol: "AAPL", assetType: "EQUITY" },
          },
        ],
      });
      insert.run(
        `t${i}`,
        `e${i}`,
        `2026-${month}-${day}`,
        raw,
        opening ? "BUY" : "SELL",
        opening ? "OPENING" : "CLOSING",
        opening ? 10 : -10,
        opening ? 100 : 110,
      );
    }
  })();
  return db;
}

test("default and YTD reports stay bounded on a large local ledger", async () => {
  const db = createFixture();
  const now = new Date("2026-12-29T18:00:00Z");
  const t0 = performance.now();
  const daily = await computePeriodReport({ period: "daily", flavor: "main", db, now });
  const dailyMs = performance.now() - t0;
  const t1 = performance.now();
  const ytd = await computePeriodReport({ period: "ytd", flavor: "main", db, now });
  const ytdMs = performance.now() - t1;
  const t2 = performance.now();
  const csv = realizedTradesCsv(ytd.trades);
  const csvMs = performance.now() - t2;
  assert.ok(daily.trades.length >= 0);
  assert.ok(csv.includes("taxBucket"));
  // Realized gains must follow raw_json cost, including the option multiplier.
  // That parse is the correctness path; keep it from regressing into multi-second hangs.
  assert.ok(dailyMs < 8_000, `daily report took ${dailyMs.toFixed(1)}ms`);
  assert.ok(ytdMs < 8_000, `YTD report took ${ytdMs.toFixed(1)}ms`);
  assert.ok(csvMs < 1_000, `CSV took ${csvMs.toFixed(1)}ms`);
  db.close();
});
