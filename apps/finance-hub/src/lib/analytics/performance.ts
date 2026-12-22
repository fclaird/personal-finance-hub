import type Database from "better-sqlite3";

import { bucketFromAccount } from "@/lib/accountBuckets";
import { getDb } from "@/lib/db";
import type { DataMode } from "@/lib/dataMode";
import type { FlavorId } from "@/lib/flavor";
import { syncedBrokerAndManualWhereSql, allSyncedAccountsWhereSql } from "@/lib/holdings/latestSnapshots";
import { POSITION_MARKET_VALUE_SQL } from "@/lib/holdings/positionMarketValue";

export type PortfolioValuePoint = {
  asOf: string;
  totalMarketValue: number;
};

export function getPortfolioValueSeries(mode: DataMode = "auto", flavor: FlavorId = "main"): PortfolioValuePoint[] {
  const db = getDb();
  const accountWhere = mode === "schwab" ? syncedBrokerAndManualWhereSql(flavor, "a") : allSyncedAccountsWhereSql(flavor, "a");
  const where = `WHERE ${accountWhere}`;

  if (mode === "schwab") {
    const av = db
      .prepare(
        `
        SELECT av.as_of AS as_of, SUM(av.equity_value) AS mv
        FROM account_value_points av
        JOIN accounts a ON a.id = av.account_id
        WHERE ${syncedBrokerAndManualWhereSql(flavor, "a")}
        GROUP BY av.as_of
        ORDER BY av.as_of ASC
      `,
      )
      .all() as Array<{ as_of: string; mv: number }>;
    if (av.length > 0) return av.map((r) => ({ asOf: r.as_of, totalMarketValue: r.mv }));
  }

  // Each sync creates per-account snapshots; roll those into a single timestamped portfolio value.
  const rows = db
    .prepare(
      `
      SELECT hs.as_of AS as_of, SUM(${POSITION_MARKET_VALUE_SQL}) AS mv
      FROM holding_snapshots hs
      JOIN accounts a ON a.id = hs.account_id
      JOIN positions p ON p.snapshot_id = hs.id
      JOIN securities s ON s.id = p.security_id
      ${where}
        AND s.security_type != 'cash'
      GROUP BY hs.as_of
      ORDER BY hs.as_of ASC
    `,
    )
    .all() as Array<{ as_of: string; mv: number }>;

  return rows.map((r) => ({ asOf: r.as_of, totalMarketValue: r.mv }));
}

type BucketKey = "combined" | "retirement" | "brokerage";

export function getPortfolioValueSeriesByBucket(
  bucket: BucketKey,
  mode: DataMode = "auto",
  flavor: FlavorId = "main",
): PortfolioValuePoint[] {
  const db = getDb();
  if (bucket === "combined") return getPortfolioValueSeries(mode, flavor);

  const accountWhere = mode === "schwab" ? syncedBrokerAndManualWhereSql(flavor, "a") : allSyncedAccountsWhereSql(flavor, "a");
  const where = `WHERE ${accountWhere}`;

  if (mode === "schwab") {
    const map = new Map<string, number>();
    const pts = db
      .prepare(
        `
        SELECT av.as_of as as_of, a.name as account_name, a.nickname as account_nickname, a.account_bucket as account_bucket, av.equity_value as mv
        FROM account_value_points av
        JOIN accounts a ON a.id = av.account_id
        WHERE ${syncedBrokerAndManualWhereSql(flavor, "a")}
        ORDER BY av.as_of ASC
      `,
      )
      .all() as Array<{ as_of: string; account_name: string; account_nickname: string | null; account_bucket: string | null; mv: number }>;
    if (pts.length > 0) {
      for (const r of pts) {
        const b = bucketFromAccount(r.account_name, r.account_nickname, r.account_bucket);
        if (b !== bucket) continue;
        map.set(r.as_of, (map.get(r.as_of) ?? 0) + r.mv);
      }
      return Array.from(map.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([asOf, totalMarketValue]) => ({ asOf, totalMarketValue }));
    }
  }

  // That query groups by as_of and type; we need to aggregate into bucket per timestamp.
  const map = new Map<string, number>();
  const snaps = db
    .prepare(
      `
      SELECT hs.as_of as as_of, a.name as account_name, a.nickname as account_nickname, a.account_bucket as account_bucket, SUM(${POSITION_MARKET_VALUE_SQL}) AS mv
      FROM holding_snapshots hs
      JOIN accounts a ON a.id = hs.account_id
      JOIN positions p ON p.snapshot_id = hs.id
      JOIN securities s ON s.id = p.security_id
      ${where}
        AND s.security_type != 'cash'
      GROUP BY hs.as_of, a.id
      ORDER BY hs.as_of ASC
    `,
    )
    .all() as Array<{ as_of: string; account_name: string; account_nickname: string | null; account_bucket: string | null; mv: number }>;

  for (const r of snaps) {
    const b = bucketFromAccount(r.account_name, r.account_nickname, r.account_bucket);
    if (b !== bucket) continue;
    map.set(r.as_of, (map.get(r.as_of) ?? 0) + r.mv);
  }

  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([asOf, totalMarketValue]) => ({ asOf, totalMarketValue }));
}

type SeriesAccount = {
  id: string;
  name: string;
  nickname: string | null;
  account_bucket: string | null;
};

function accountsForSeries(db: Database.Database, mode: DataMode, flavor: FlavorId): SeriesAccount[] {
  const where = mode === "schwab" ? syncedBrokerAndManualWhereSql(flavor, "a") : allSyncedAccountsWhereSql(flavor, "a");
  return db
    .prepare(
      `SELECT a.id AS id, a.name AS name, a.nickname AS nickname, a.account_bucket AS account_bucket
       FROM accounts a
       WHERE ${where}`,
    )
    .all() as SeriesAccount[];
}

/**
 * Last portfolio total for one bucket.
 * The week-ending snapshot only stores this point. Reading every
 * account_value_points row (years of minute buckets) into one array was the
 * multi-second `.all()` on the holdings sync, and the garbage collector showed
 * up beside it.
 */
export function latestPortfolioValueByBucket(
  db: Database.Database,
  bucket: BucketKey,
  mode: DataMode = "auto",
  flavor: FlavorId = "main",
): PortfolioValuePoint | null {
  const accounts = accountsForSeries(db, mode, flavor).filter((account) => {
    if (bucket === "combined") return true;
    return bucketFromAccount(account.name, account.nickname, account.account_bucket) === bucket;
  });
  if (accounts.length === 0) return null;
  const ids = accounts.map((account) => account.id);
  if (mode === "schwab") {
    const fromBalances = latestSharedAccountValue(db, ids);
    if (fromBalances) return fromBalances;
  }
  return latestSharedHoldingsValue(db, ids);
}

function latestSharedAccountValue(db: Database.Database, accountIds: readonly string[]): PortfolioValuePoint | null {
  const latest = db.prepare(
    `SELECT as_of AS asOf, equity_value AS equity
     FROM account_value_points
     WHERE account_id = ?
     ORDER BY as_of DESC
     LIMIT 1`,
  );
  let maxAsOf = "";
  const rows: Array<{ asOf: string; equity: number }> = [];
  for (const accountId of accountIds) {
    const row = latest.get(accountId) as { asOf: string; equity: number } | undefined;
    if (!row) continue;
    rows.push(row);
    if (row.asOf > maxAsOf) maxAsOf = row.asOf;
  }
  if (!maxAsOf) return null;
  let total = 0;
  let any = false;
  for (const row of rows) {
    if (row.asOf !== maxAsOf) continue;
    total += row.equity;
    any = true;
  }
  return any ? { asOf: maxAsOf, totalMarketValue: total } : null;
}

function latestSharedHoldingsValue(db: Database.Database, accountIds: readonly string[]): PortfolioValuePoint | null {
  const latest = db.prepare(
    `SELECT as_of AS asOf FROM holding_snapshots WHERE account_id = ? ORDER BY as_of DESC LIMIT 1`,
  );
  const atAsOf = db.prepare(`SELECT id FROM holding_snapshots WHERE account_id = ? AND as_of = ?`);
  const sum = db.prepare(
    `SELECT SUM(${POSITION_MARKET_VALUE_SQL}) AS mv
     FROM positions p
     JOIN securities s ON s.id = p.security_id
     WHERE p.snapshot_id = ? AND s.security_type != 'cash'`,
  );
  let maxAsOf = "";
  for (const accountId of accountIds) {
    const row = latest.get(accountId) as { asOf: string } | undefined;
    if (row && row.asOf > maxAsOf) maxAsOf = row.asOf;
  }
  if (!maxAsOf) return null;
  let total = 0;
  let any = false;
  for (const accountId of accountIds) {
    const snaps = atAsOf.all(accountId, maxAsOf) as Array<{ id: string }>;
    for (const snap of snaps) {
      total += (sum.get(snap.id) as { mv: number | null }).mv ?? 0;
      any = true;
    }
  }
  return any ? { asOf: maxAsOf, totalMarketValue: total } : null;
}

