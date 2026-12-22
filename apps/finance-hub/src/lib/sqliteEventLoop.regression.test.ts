import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import Database from "better-sqlite3";

import { latestPortfolioValueByBucket } from "@/lib/analytics/performance";
import { latestSnapshotIds, latestSnapshotPerAccountJoinSql } from "@/lib/holdings/latestSnapshots";
import { schwabAccountValuesFresh } from "@/lib/schwab/accountValuePoints";
import { getCachedCandles } from "@/lib/terminal/ohlcv";
import {
  schwabLiquidationFromDb,
  schwabPriorEquityFromLatestSync,
} from "@/lib/terminal/portfolioAccountTotals";
import { applyRuntimePragmas, JOURNAL_SIZE_LIMIT_BYTES } from "@/lib/dbPragmas";
import { checkpointWalOffThread } from "@/lib/eventLoopDiag";
import { carryForwardGreeksFromPriorSnapshots } from "@/lib/schwab/greeksCarryForward";
import { pruneHoldingSnapshots } from "@/lib/schwab/pruneHoldingSnapshots";
import { writeQuoteCloses } from "@/lib/schwab/schwabQuotesPersist";
import { shouldCheckpointWal, WAL_CHECKPOINT_BYTES, WAL_CHECKPOINT_INTERVAL_MS } from "@/lib/scheduler";
import { longShareQuantityForUnderlying } from "@/lib/strategy/equityCoverage";

function elapsedMs(fn: () => void): number {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
}

async function eventLoopGapMs(work: () => void): Promise<number> {
  let max = 0;
  let last = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    max = Math.max(max, now - last);
    last = now;
  }, 15);
  await new Promise((resolve) => setImmediate(resolve));
  last = Date.now();
  work();
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setTimeout(resolve, 40));
  clearInterval(timer);
  return max;
}

function openSchemaDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(fs.readFileSync(path.join(process.cwd(), "src", "db", "schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'Schwab', 'active')`,
  ).run();
  return db;
}

function planDetail(db: Database.Database, sql: string, ...params: unknown[]): string {
  return db
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...params)
    .map((row) => String((row as { detail?: string }).detail ?? ""))
    .join("\n");
}

test("latest portfolio total does not scan account value history", () => {
  const db = openSchemaDb();
  const accounts = ["schwab_1", "schwab_2", "schwab_3", "schwab_4"];
  const insertAccount = db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES (?, 'c1', ?, 'brokerage', 'brokerage')`,
  );
  for (const id of accounts) insertAccount.run(id, id);
  const insertPoint = db.prepare(
    `INSERT INTO account_value_points (account_id, as_of, equity_value, source) VALUES (?, ?, ?, 'schwab_balances')`,
  );
  const points = 20_000;
  db.transaction(() => {
    const start = Date.parse("2024-01-01T14:30:00.000Z");
    for (let i = 0; i < points; i++) {
      const asOf = new Date(start + i * 600_000).toISOString();
      for (const id of accounts) insertPoint.run(id, asOf, 1000 + i);
    }
  })();

  const scanMs = elapsedMs(() => {
    db.prepare(
      `SELECT av.as_of AS as_of, av.equity_value AS mv
       FROM account_value_points av
       JOIN accounts a ON a.id = av.account_id
       ORDER BY av.as_of ASC`,
    ).all();
  });
  const latestMs = elapsedMs(() => {
    latestPortfolioValueByBucket(db, "combined", "schwab");
  });
  const latest = latestPortfolioValueByBucket(db, "combined", "schwab");
  assert.ok(latest);
  assert.equal(latest.totalMarketValue, (1000 + points - 1) * accounts.length);
  assert.ok(latestMs < 200, `latest read blocked ${latestMs.toFixed(1)}ms`);
  assert.ok(scanMs > latestMs * 8, `history scan ${scanMs.toFixed(1)}ms vs latest ${latestMs.toFixed(1)}ms`);
  const seek = planDetail(
    db,
    `SELECT as_of, equity_value FROM account_value_points WHERE account_id = ? ORDER BY as_of DESC LIMIT 1`,
    "schwab_1",
  );
  assert.match(seek, /sqlite_autoindex_account_value_points_1|PRIMARY KEY/i);
  db.close();
});

test("quote closes and positions day prices use a date or primary-key seek", () => {
  const db = openSchemaDb();
  const insert = db.prepare(
    `INSERT INTO price_points (provider, symbol, date, close) VALUES ('schwab', ?, ?, ?)`,
  );
  const symbols = 120;
  const days = 400;
  db.transaction(() => {
    for (let s = 0; s < symbols; s++) {
      for (let d = 0; d < days; d++) {
        const date = new Date(Date.UTC(2023, 0, 1) + d * 86_400_000).toISOString().slice(0, 10);
        insert.run(`S${s}`, date, d + 1);
      }
    }
  })();
  const day = "2023-06-01";
  const datePlan = planDetail(
    db,
    `SELECT symbol, close FROM price_points WHERE provider = 'schwab' AND date = ?`,
    day,
  );
  assert.match(datePlan, /idx_price_points_provider_date_symbol/);
  const pointPlan = planDetail(
    db,
    `SELECT close FROM price_points WHERE provider = 'schwab' AND symbol = ? AND date = ?`,
    "S1",
    day,
  );
  assert.match(pointPlan, /PRIMARY KEY|sqlite_autoindex_price_points/i);

  const rows = Array.from({ length: 80 }, (_, i) => ({ symbol: `S${i}`, date: day, close: 50 }));
  const writeMs = elapsedMs(() => {
    const wrote = writeQuoteCloses(db, rows);
    assert.equal(wrote.unchanged, 0);
    assert.equal(wrote.written, 80);
  });
  assert.ok(writeMs < 200, `writeQuoteCloses blocked ${writeMs.toFixed(1)}ms`);
  const second = writeQuoteCloses(db, rows);
  assert.equal(second.written, 0);
  assert.equal(second.unchanged, 80);
  db.close();
});

test("covered-call share lookup uses the equity symbol index", async () => {
  const db = openSchemaDb();
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_1', 'c1', 'Brokerage', 'brokerage', 'brokerage')`,
  ).run();
  const insert = db.prepare(
    `INSERT INTO broker_transactions (
       id, account_id, external_activity_id, trade_date, transaction_type, raw_json,
       symbol, asset_type, instruction, quantity
     ) VALUES (?, 'schwab_1', ?, ?, 'TRADE', '{}', ?, 'EQUITY', 'BUY', 1)`,
  );
  db.transaction(() => {
    for (let i = 0; i < 20_000; i++) {
      insert.run(`t${i}`, `e${i}`, `2024-01-${String((i % 28) + 1).padStart(2, "0")}`, i % 40 === 0 ? "AAPL" : `X${i % 300}`);
    }
  })();
  const plan = planDetail(
    db,
    `SELECT quantity FROM broker_transactions
     WHERE account_id = ? AND asset_type = 'EQUITY' AND symbol = ? AND trade_date <= ?`,
    "schwab_1",
    "AAPL",
    "2024-06-01",
  );
  assert.match(plan, /idx_broker_tx_account_asset_symbol_date/);
  const ms = elapsedMs(() => {
    for (let i = 0; i < 200; i++) longShareQuantityForUnderlying(db, "schwab_1", "AAPL", "2024-06-01");
  });
  assert.ok(ms < 200, `200 coverage lookups blocked ${ms.toFixed(1)}ms`);
  const gap = await eventLoopGapMs(() => {
    for (let i = 0; i < 200; i++) longShareQuantityForUnderlying(db, "schwab_1", "AAPL", "2024-06-01");
  });
  assert.ok(gap < 200, `event loop gap ${gap}ms during coverage lookups`);
  db.close();
});

test("carry-forward copies the newest prior delta in one pass", () => {
  const db = openSchemaDb();
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_1', 'c1', 'Brokerage', 'brokerage', 'brokerage')`,
  ).run();
  db.prepare(
    `INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_opt', 'SPY   260619C00500000', 'SPY call', 'option')`,
  ).run();
  const insertSnap = db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES (?, 'schwab_1', ?)`);
  const insertPos = db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity) VALUES (?, ?, 'sec_opt', 1)`,
  );
  const insertGreek = db.prepare(
    `INSERT INTO option_greeks (id, position_id, delta, updated_at) VALUES (?, ?, ?, datetime('now'))`,
  );
  insertSnap.run("snap_old", "2026-01-01T15:00:00.000Z");
  insertPos.run("pos_old", "snap_old");
  insertGreek.run("g_old", "pos_old", 0.22);
  insertSnap.run("snap_mid", "2026-02-01T15:00:00.000Z");
  insertPos.run("pos_mid", "snap_mid");
  insertGreek.run("g_mid", "pos_mid", 0.41);
  insertSnap.run("snap_new", "2026-03-01T15:00:00.000Z");
  insertPos.run("pos_new", "snap_new");
  insertSnap.run("snap_kept", "2026-03-01T15:00:00.000Z");
  // A second account is not required. A current row that already has a delta stays put.
  db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity) VALUES ('pos_kept', 'snap_new', 'sec_opt', 1)`,
  ).run();
  insertGreek.run("g_kept", "pos_kept", 0.9);

  const ms = elapsedMs(() => {
    const copied = carryForwardGreeksFromPriorSnapshots(db, ["snap_new"]);
    assert.equal(copied, 1);
  });
  assert.ok(ms < 200, `carry-forward blocked ${ms.toFixed(1)}ms`);
  const copied = db.prepare(`SELECT delta FROM option_greeks WHERE position_id = 'pos_new'`).get() as { delta: number };
  const kept = db.prepare(`SELECT delta FROM option_greeks WHERE position_id = 'pos_kept'`).get() as { delta: number };
  assert.equal(copied.delta, 0.41);
  assert.equal(kept.delta, 0.9);
  db.close();
});

test("prune ranks snapshots instead of counting newer rows per snapshot", () => {
  const db = openSchemaDb();
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_1', 'c1', 'Brokerage', 'brokerage', 'brokerage')`,
  ).run();
  const insert = db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES (?, 'schwab_1', ?)`);
  db.transaction(() => {
    for (let i = 0; i < 4_000; i++) {
      insert.run(`snap_${String(i).padStart(5, "0")}`, new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString());
    }
  })();
  const ms = elapsedMs(() => {
    const removed = pruneHoldingSnapshots(db, 7);
    assert.equal(removed, 3_993);
  });
  assert.ok(ms < 200, `prune blocked ${ms.toFixed(1)}ms`);
  const left = db.prepare(`SELECT COUNT(*) AS c FROM holding_snapshots`).get() as { c: number };
  assert.equal(left.c, 7);
  const newest = db.prepare(`SELECT id FROM holding_snapshots ORDER BY as_of DESC LIMIT 1`).get() as { id: string };
  assert.equal(newest.id, "snap_03999");
  db.close();
});

test("situation pages seek the trade-date index", () => {
  const db = openSchemaDb();
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_1', 'c1', 'Brokerage', 'brokerage', 'brokerage')`,
  ).run();
  db.prepare(
    `INSERT INTO broker_transactions (
       id, account_id, external_activity_id, trade_date, transaction_type, raw_json
     ) VALUES ('t1', 'schwab_1', 'e1', '2024-01-02', 'TRADE', '{}')`,
  ).run();
  const plan = planDetail(
    db,
    `SELECT id FROM broker_transactions
     WHERE (transaction_type IS NULL OR UPPER(transaction_type) = 'TRADE')
       AND (trade_date > ? OR (trade_date = ? AND id > ?))
     ORDER BY trade_date ASC, id ASC
     LIMIT 100`,
    "",
    "",
    "",
  );
  assert.match(plan, /idx_broker_tx_trade_date_id/);
  db.close();
});

test("passive checkpoint runs off the request thread", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fh-wal-gap-"));
  const dbPath = path.join(dir, "hub.sqlite");
  const db = new Database(dbPath);
  try {
    applyRuntimePragmas(db);
    db.exec("CREATE TABLE ticks (id INTEGER PRIMARY KEY, body TEXT)");
    const insert = db.prepare("INSERT INTO ticks (body) VALUES (?)");
    const body = "x".repeat(2048);
    db.transaction(() => {
      for (let i = 0; i < 3_000; i++) insert.run(body);
    })();
    const walPath = `${dbPath}-wal`;
    const before = fs.statSync(walPath).size;
    assert.ok(before > 1024 * 1024, `wal was only ${before} bytes`);

    let maxGap = 0;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      maxGap = Math.max(maxGap, now - last);
      last = now;
    }, 15);
    await new Promise((resolve) => setImmediate(resolve));
    last = Date.now();
    const checkpoint = await checkpointWalOffThread(dbPath);
    await new Promise((resolve) => setTimeout(resolve, 40));
    clearInterval(timer);

    assert.equal(checkpoint.busy, 0);
    assert.ok(checkpoint.checkpointed > 0);
    assert.ok(maxGap < 200, `event loop gap ${maxGap}ms during off-thread checkpoint`);
    const after = fs.existsSync(walPath) ? fs.statSync(walPath).size : 0;
    assert.ok(after <= JOURNAL_SIZE_LIMIT_BYTES, `wal left at ${after} bytes`);
    assert.ok(after < before);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("glance latest account values seek each account instead of grouping history", () => {
  const db = openSchemaDb();
  const accounts = ["schwab_1", "schwab_2", "schwab_3", "schwab_4"];
  const insertAccount = db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES (?, 'c1', ?, 'brokerage', 'brokerage')`,
  );
  for (const id of accounts) insertAccount.run(id, id);
  const insertPoint = db.prepare(
    `INSERT INTO account_value_points (account_id, as_of, equity_value, prior_equity_value, source)
     VALUES (?, ?, ?, ?, 'schwab_balances')`,
  );
  const points = 20_000;
  db.transaction(() => {
    const start = Date.parse("2024-01-01T14:30:00.000Z");
    for (let i = 0; i < points; i++) {
      const asOf = new Date(start + i * 180_000).toISOString();
      for (const id of accounts) insertPoint.run(id, asOf, 1000 + i, 900 + i);
    }
  })();

  const groupedMs = elapsedMs(() => {
    db.prepare(
      `SELECT account_id, MAX(as_of) AS max_as_of FROM account_value_points GROUP BY account_id`,
    ).all();
  });
  const latestMs = elapsedMs(() => {
    const current = schwabLiquidationFromDb(db, "main");
    const prior = schwabPriorEquityFromLatestSync(db, "main");
    assert.equal(current.current, (1000 + points - 1) * accounts.length);
    assert.equal(prior.prior, (900 + points - 1) * accounts.length);
  });
  assert.ok(latestMs < 50, `latest glance liquidation blocked ${latestMs.toFixed(1)}ms`);
  assert.ok(groupedMs > latestMs * 4, `group-by ${groupedMs.toFixed(1)}ms vs latest ${latestMs.toFixed(1)}ms`);
  const seek = planDetail(
    db,
    `SELECT as_of, equity_value, prior_equity_value FROM account_value_points WHERE account_id = ? ORDER BY as_of DESC LIMIT 1`,
    "schwab_1",
  );
  assert.match(seek, /sqlite_autoindex_account_value_points_1|PRIMARY KEY/i);
  db.close();
});

test("latest snapshot lookup seeks one row per account", () => {
  const db = openSchemaDb();
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_1', 'c1', 'Brokerage', 'brokerage', 'brokerage')`,
  ).run();
  const insert = db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES (?, 'schwab_1', ?)`);
  db.transaction(() => {
    for (let i = 0; i < 8_000; i++) {
      insert.run(`snap_${String(i).padStart(5, "0")}`, new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString());
    }
  })();
  const groupedMs = elapsedMs(() => {
    db.prepare(`SELECT account_id, MAX(as_of) AS max_as_of FROM holding_snapshots GROUP BY account_id`).all();
  });
  const latestMs = elapsedMs(() => {
    const ids = latestSnapshotIds(db, "schwab_only", "main");
    assert.deepEqual(ids, ["snap_07999"]);
  });
  assert.ok(latestMs < 50, `latest snapshot lookup blocked ${latestMs.toFixed(1)}ms`);
  const seek = planDetail(
    db,
    `SELECT MAX(as_of) FROM holding_snapshots WHERE account_id = ?`,
    "schwab_1",
  );
  assert.match(seek, /idx_holding_snapshots_account_as_of/);
  void groupedMs;
  db.close();
});

test("glance freshness seeks each Schwab account instead of scanning value history", () => {
  const db = openSchemaDb();
  const accounts = ["schwab_1", "schwab_2", "schwab_3", "schwab_4"];
  const insertAccount = db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES (?, 'c1', ?, 'brokerage', 'brokerage')`,
  );
  for (const id of accounts) insertAccount.run(id, id);
  const insertPoint = db.prepare(
    `INSERT INTO account_value_points (account_id, as_of, equity_value, source) VALUES (?, ?, ?, 'schwab_balances')`,
  );
  const points = 40_000;
  db.transaction(() => {
    const start = Date.now() - points * 60_000;
    for (let i = 0; i < points; i++) {
      const asOf = new Date(start + i * 60_000).toISOString();
      for (const id of accounts) insertPoint.run(id, asOf, 1000 + i);
    }
  })();
  const scanPlan = planDetail(
    db,
    `SELECT as_of AS maxAsOf FROM account_value_points WHERE account_id LIKE 'schwab_%' ORDER BY as_of DESC LIMIT 1`,
  );
  assert.match(scanPlan, /SCAN account_value_points/i);
  const scanMs = elapsedMs(() => {
    db.prepare(
      `SELECT as_of AS maxAsOf FROM account_value_points WHERE account_id LIKE 'schwab_%' ORDER BY as_of DESC LIMIT 1`,
    ).get();
  });
  const freshMs = elapsedMs(() => {
    assert.equal(schwabAccountValuesFresh(db, 120_000), true);
  });
  assert.ok(freshMs < 50, `glance freshness blocked ${freshMs.toFixed(1)}ms`);
  assert.ok(scanMs > freshMs * 4, `LIKE scan ${scanMs.toFixed(1)}ms vs seek ${freshMs.toFixed(1)}ms`);
  const seek = planDetail(
    db,
    `SELECT as_of AS maxAsOf FROM account_value_points WHERE account_id = ? ORDER BY as_of DESC LIMIT 1`,
    "schwab_1",
  );
  assert.match(seek, /sqlite_autoindex_account_value_points_1|PRIMARY KEY/i);
  db.close();
});

test("latest snapshot join starts from accounts and does not scan snapshot history", () => {
  const db = openSchemaDb();
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_1', 'c1', 'Brokerage', 'brokerage', 'brokerage')`,
  ).run();
  db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_spy', 'SPY', 'SPY', 'equity')`).run();
  const insertSnap = db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES (?, 'schwab_1', ?)`);
  const insertPos = db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES (?, ?, 'sec_spy', 1, 10, 10)`,
  );
  db.transaction(() => {
    for (let i = 0; i < 12_000; i++) {
      const id = `snap_${String(i).padStart(5, "0")}`;
      insertSnap.run(id, new Date(Date.UTC(2020, 0, 1) + i * 60_000).toISOString());
      insertPos.run(`pos_${String(i).padStart(5, "0")}`, id);
    }
  })();
  const sql = `
    SELECT hs.id AS snapshot_id
    FROM accounts a
    ${latestSnapshotPerAccountJoinSql("hs")}
    WHERE a.id = 'schwab_1'
  `;
  const plan = planDetail(db, sql);
  assert.doesNotMatch(plan, /SCAN hs/);
  assert.doesNotMatch(plan, /SCAN holding_snapshots/);
  assert.match(plan, /SEARCH s_latest USING INDEX idx_holding_snapshots_account_as_of|SEARCH holding_snapshots/i);
  const latestMs = elapsedMs(() => {
    const ids = latestSnapshotIds(db, "schwab_only", "main");
    assert.deepEqual(ids, ["snap_11999"]);
  });
  assert.ok(latestMs < 50, `latest snapshot lookup blocked ${latestMs.toFixed(1)}ms`);
  db.close();
});

test("candle cache reads stay inside a bounded lookback", () => {
  const db = openSchemaDb();
  const insertCandle = db.prepare(
    `INSERT INTO ohlcv_points (provider, symbol, interval, ts_ms, open, high, low, close, volume)
     VALUES ('schwab', 'SPY', '5m', ?, 1, 1, 1, 1, 1)`,
  );
  const bars = 20_000;
  const start = Date.now() - bars * 300_000;
  db.transaction(() => {
    for (let i = 0; i < bars; i++) insertCandle.run(start + i * 300_000);
  })();
  const previous = globalThis.__fhSqlite;
  globalThis.__fhSqlite = db;
  try {
    const boundedPlan = planDetail(
      db,
      `SELECT ts_ms FROM ohlcv_points WHERE provider='schwab' AND symbol=? AND interval=? AND ts_ms >= ? ORDER BY ts_ms ASC`,
      "SPY",
      "5m",
      Date.now() - 10 * 24 * 60 * 60 * 1000,
    );
    assert.match(boundedPlan, /ts_ms>/);
    const boundedMs = elapsedMs(() => {
      const rows = getCachedCandles("SPY", "5m");
      assert.ok(rows.length < bars, `bounded candle read returned ${rows.length} of ${bars} bars`);
      assert.ok(rows.length > 0);
    });
    assert.ok(boundedMs < 50, `bounded candle read blocked ${boundedMs.toFixed(1)}ms`);
  } finally {
    if (previous) globalThis.__fhSqlite = previous;
    else delete globalThis.__fhSqlite;
    db.close();
  }
});

test("checkpoint is due every minute or when the WAL passes 1MB", () => {
  assert.equal(WAL_CHECKPOINT_INTERVAL_MS, 60_000);
  assert.equal(WAL_CHECKPOINT_BYTES, 1024 * 1024);
  assert.equal(shouldCheckpointWal(60_000, 0), true);
  assert.equal(shouldCheckpointWal(30_000, 0), false);
  assert.equal(shouldCheckpointWal(1_000, 0, WAL_CHECKPOINT_INTERVAL_MS, WAL_CHECKPOINT_BYTES), true);
  assert.equal(JOURNAL_SIZE_LIMIT_BYTES, 4 * 1024 * 1024);
});
