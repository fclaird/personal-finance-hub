import fs from "node:fs";
import path from "node:path";

import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";

import { loadRealizedTrades } from "@/lib/analytics/periodReport";
import { securityLegsOf, type SchwabTxnRaw } from "@/lib/schwab/transactionNormalize";

type FixtureRow = {
  id: string;
  accountId: string;
  date: string;
  type: string;
  raw: SchwabTxnRaw;
  symbol: string;
  instruction: string;
  effect: string;
  quantity: number;
  price: number;
  legCount: number;
};

function createDb(): Database.Database {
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
  return db;
}

function insert(db: Database.Database, row: FixtureRow): void {
  db.prepare(
    `INSERT INTO broker_transactions (
       id, account_id, external_activity_id, trade_date, transaction_type, raw_json, symbol,
       instruction, position_effect, quantity, price, leg_count, asset_type
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.accountId,
    row.id,
    row.date,
    row.type,
    JSON.stringify(row.raw),
    row.symbol,
    row.instruction,
    row.effect,
    row.quantity,
    row.price,
    row.legCount,
    row.symbol.includes("P00") || row.symbol.includes("C00") ? "OPTION" : "EQUITY",
  );
}

/** Independent raw_json walk used as the equivalence oracle. */
function rawPathTotals(rows: FixtureRow[], startYmd: string, endYmd: string) {
  const lots = new Map<string, Array<{ qty: number; perUnit: number; acquired: string }>>();
  const byAccount = new Map<string, { realized: number; short: number; long: number; wash: number }>();
  const purchases: Array<{ accountId: string; symbol: string; date: string; qty: number }> = [];

  const bump = (accountId: string) => {
    const cur = byAccount.get(accountId) ?? { realized: 0, short: 0, long: 0, wash: 0 };
    byAccount.set(accountId, cur);
    return cur;
  };

  for (const row of rows) {
    if (row.type !== "TRADE") continue;
    for (const leg of securityLegsOf(row.raw)) {
      const effect = (leg.positionEffect ?? "").toUpperCase();
      const sym = leg.instrument?.symbol?.trim();
      if (!sym) continue;
      const qty = Number(leg.quantity ?? leg.amount);
      const cost = Number(leg.cost);
      if (!Number.isFinite(qty) || !Number.isFinite(cost) || qty === 0) continue;
      const perUnit = Math.abs(cost) / Math.abs(qty);
      const key = `${row.accountId}::${sym}`;
      if (effect === "OPENING") {
        const bucket = lots.get(key) ?? [];
        bucket.push({ qty, perUnit, acquired: row.date });
        lots.set(key, bucket);
        if (qty > 0) purchases.push({ accountId: row.accountId, symbol: sym, date: row.date, qty });
        continue;
      }
      if (effect !== "CLOSING") continue;
      const bucket = lots.get(key) ?? [];
      let remaining = qty;
      let gain = 0;
      let acquired = row.date;
      while (Math.abs(remaining) > 1e-9 && bucket.length > 0) {
        const lot = bucket[0]!;
        if (lot.qty * remaining > 0) break;
        const matched = Math.sign(remaining) * Math.min(Math.abs(lot.qty), Math.abs(remaining));
        gain += lot.qty > 0 ? (perUnit - lot.perUnit) * Math.abs(matched) : (lot.perUnit - perUnit) * Math.abs(matched);
        acquired = lot.acquired;
        lot.qty += matched;
        remaining -= matched;
        if (Math.abs(lot.qty) < 1e-9) bucket.shift();
      }
      if (row.date < startYmd || row.date > endYmd) continue;
      const acc = bump(row.accountId);
      acc.realized += gain;
      const days = Math.round((Date.parse(`${row.date}T12:00:00Z`) - Date.parse(`${acquired}T12:00:00Z`)) / 86_400_000);
      if (days > 365) acc.long += gain;
      else acc.short += gain;
      if (row.accountId === "schwab_joint" && gain < 0) {
        const wash = purchases.some(
          (buy) =>
            buy.symbol === sym &&
            buy.date >= row.date &&
            buy.date <= "2026-04-15" &&
            Math.abs(Date.parse(`${buy.date}T12:00:00Z`) - Date.parse(`${row.date}T12:00:00Z`)) <= 30 * 86_400_000,
        );
        if (wash) acc.wash += 1;
      }
    }
  }
  return byAccount;
}

test("realized loader matches the raw_json path on a mixed equity and option fixture", () => {
  const db = createDb();
  const rows: FixtureRow[] = [
    {
      id: "eq-open",
      accountId: "schwab_joint",
      date: "2025-01-02",
      type: "TRADE",
      symbol: "AAPL",
      instruction: "BUY",
      effect: "OPENING",
      quantity: 100,
      price: 10,
      legCount: 1,
      raw: {
        type: "TRADE",
        transactionItem: [
          {
            instruction: "BUY",
            positionEffect: "OPENING",
            quantity: 100,
            price: 10,
            cost: -1000,
            instrument: { symbol: "AAPL", assetType: "EQUITY" },
          },
        ],
      },
    },
    {
      id: "eq-partial",
      accountId: "schwab_joint",
      date: "2026-02-01",
      type: "TRADE",
      symbol: "AAPL",
      instruction: "SELL",
      effect: "CLOSING",
      quantity: -40,
      price: 12,
      legCount: 1,
      raw: {
        type: "TRADE",
        transactionItem: [
          {
            instruction: "SELL",
            positionEffect: "CLOSING",
            quantity: -40,
            price: 12,
            cost: 480,
            instrument: { symbol: "AAPL", assetType: "EQUITY" },
          },
        ],
      },
    },
    {
      id: "eq-loss",
      accountId: "schwab_joint",
      date: "2026-03-01",
      type: "TRADE",
      symbol: "AAPL",
      instruction: "SELL",
      effect: "CLOSING",
      quantity: -10,
      price: 9,
      legCount: 1,
      raw: {
        type: "TRADE",
        transactionItem: [
          {
            instruction: "SELL",
            positionEffect: "CLOSING",
            quantity: -10,
            price: 9,
            cost: 90,
            instrument: { symbol: "AAPL", assetType: "EQUITY" },
          },
        ],
      },
    },
    {
      id: "eq-wash-buy",
      accountId: "schwab_joint",
      date: "2026-03-10",
      type: "TRADE",
      symbol: "AAPL",
      instruction: "BUY",
      effect: "OPENING",
      quantity: 10,
      price: 11,
      legCount: 1,
      raw: {
        type: "TRADE",
        transactionItem: [
          {
            instruction: "BUY",
            positionEffect: "OPENING",
            quantity: 10,
            price: 11,
            cost: -110,
            instrument: { symbol: "AAPL", assetType: "EQUITY" },
          },
        ],
      },
    },
    {
      id: "opt-open",
      accountId: "schwab_joint",
      date: "2026-04-01",
      type: "TRADE",
      symbol: "AAPL  260417P00150000",
      instruction: "SELL_TO_OPEN",
      effect: "OPENING",
      quantity: 2,
      price: 5,
      legCount: 1,
      raw: {
        type: "TRADE",
        transactionItem: [
          {
            instruction: "SELL_TO_OPEN",
            positionEffect: "OPENING",
            quantity: -2,
            price: 5,
            cost: 1000,
            instrument: { symbol: "AAPL  260417P00150000", assetType: "OPTION" },
          },
        ],
      },
    },
    {
      id: "opt-close",
      accountId: "schwab_joint",
      date: "2026-04-10",
      type: "TRADE",
      symbol: "AAPL  260417P00150000",
      instruction: "BUY_TO_CLOSE",
      effect: "CLOSING",
      quantity: 2,
      price: 2,
      legCount: 1,
      raw: {
        type: "TRADE",
        transactionItem: [
          {
            instruction: "BUY_TO_CLOSE",
            positionEffect: "CLOSING",
            quantity: 2,
            price: 2,
            cost: -410,
            instrument: { symbol: "AAPL  260417P00150000", assetType: "OPTION" },
          },
        ],
      },
    },
    {
      id: "short-open",
      accountId: "schwab_joint",
      date: "2026-05-01",
      type: "TRADE",
      symbol: "TSLA",
      instruction: "SELL_SHORT",
      effect: "OPENING",
      quantity: -50,
      price: 20,
      legCount: 1,
      raw: {
        type: "TRADE",
        transactionItem: [
          {
            instruction: "SELL_SHORT",
            positionEffect: "OPENING",
            quantity: -50,
            price: 20,
            cost: 1000,
            instrument: { symbol: "TSLA", assetType: "EQUITY" },
          },
        ],
      },
    },
    {
      id: "short-close",
      accountId: "schwab_joint",
      date: "2026-05-20",
      type: "TRADE",
      symbol: "TSLA",
      instruction: "BUY_TO_COVER",
      effect: "CLOSING",
      quantity: 50,
      price: 15,
      legCount: 1,
      raw: {
        type: "TRADE",
        transactionItem: [
          {
            instruction: "BUY_TO_COVER",
            positionEffect: "CLOSING",
            quantity: 50,
            price: 15,
            cost: -750,
            instrument: { symbol: "TSLA", assetType: "EQUITY" },
          },
        ],
      },
    },
    {
      id: "assign",
      accountId: "schwab_joint",
      date: "2026-05-21",
      type: "RECEIVE_AND_DELIVER",
      symbol: "AAPL",
      instruction: "BUY",
      effect: "OPENING",
      quantity: 100,
      price: 150,
      legCount: 1,
      raw: {
        type: "RECEIVE_AND_DELIVER",
        transactionItem: [
          {
            instruction: "BUY",
            positionEffect: "OPENING",
            quantity: 100,
            price: 150,
            cost: -15000,
            instrument: { symbol: "AAPL", assetType: "EQUITY" },
          },
        ],
      },
    },
    {
      id: "ira-open",
      accountId: "schwab_ira",
      date: "2025-06-01",
      type: "TRADE",
      symbol: "MSFT",
      instruction: "BUY",
      effect: "OPENING",
      quantity: 10,
      price: 100,
      legCount: 1,
      raw: {
        type: "TRADE",
        transactionItem: [
          {
            instruction: "BUY",
            positionEffect: "OPENING",
            quantity: 10,
            price: 100,
            cost: -1000,
            instrument: { symbol: "MSFT", assetType: "EQUITY" },
          },
        ],
      },
    },
    {
      id: "ira-close",
      accountId: "schwab_ira",
      date: "2026-06-15",
      type: "TRADE",
      symbol: "MSFT",
      instruction: "SELL",
      effect: "CLOSING",
      quantity: -10,
      price: 130,
      legCount: 1,
      raw: {
        type: "TRADE",
        transactionItem: [
          {
            instruction: "SELL",
            positionEffect: "CLOSING",
            quantity: -10,
            price: 130,
            cost: 1300,
            instrument: { symbol: "MSFT", assetType: "EQUITY" },
          },
        ],
      },
    },
  ];

  for (const row of rows) insert(db, row);

  const loaded = loadRealizedTrades(db, "main", "2026-01-01", "2026-12-31");
  const expected = rawPathTotals(rows, "2026-01-01", "2026-12-31");

  for (const accountId of ["schwab_joint", "schwab_ira"]) {
    const trades = loaded.trades.filter((trade) => trade.accountId === accountId);
    const realized = trades.reduce((sum, trade) => sum + (trade.realizedDollars ?? 0), 0);
    const short = trades.reduce((sum, trade) => sum + (trade.shortTermDollars ?? 0), 0);
    const long = trades.reduce((sum, trade) => sum + (trade.longTermDollars ?? 0), 0);
    const want = expected.get(accountId)!;
    assert.equal(Math.round(realized * 100) / 100, Math.round(want.realized * 100) / 100);
    assert.equal(Math.round(short * 100) / 100, Math.round(want.short * 100) / 100);
    assert.equal(Math.round(long * 100) / 100, Math.round(want.long * 100) / 100);
  }

  const loss = loaded.trades.find((trade) => trade.id.startsWith("eq-loss"));
  assert.equal(loss?.washSale, true);

  const optionClose = loaded.trades.find((trade) => trade.symbol?.includes("P00"));
  assert.ok(optionClose);
  assert.equal(optionClose?.realizedDollars, 590);
  assert.equal(loaded.trades.find((trade) => trade.accountId === "schwab_ira")?.taxBucket, "tax_sheltered");
  db.close();
});
