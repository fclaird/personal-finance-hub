import type Database from "better-sqlite3";

import type { FlavorId } from "@/lib/flavor";
import { allSyncedAccountsWhereSql } from "@/lib/holdings/latestSnapshots";
import type { ExternalCashFlow } from "@/lib/performance/cashFlowReturns";

const CASH_FLOW_TYPES = [
  "ACH_RECEIPT",
  "ACH_DISBURSEMENT",
  "CASH_RECEIPT",
  "CASH_DISBURSEMENT",
  "ELECTRONIC_FUND",
  "WIRE_IN",
  "WIRE_OUT",
] as const;

const TRADE_TYPE = "TRADE";
const DIVIDEND_TYPES = new Set(["DIVIDEND_OR_INTEREST", "DIVIDEND", "INTEREST"]);

function ymd(iso: string): string {
  return iso.slice(0, 10);
}

export function loadExternalCashFlows(
  db: Database.Database,
  flavor: FlavorId,
  startDate: string,
  endDate: string,
): { flows: ExternalCashFlow[]; historyPresent: boolean } {
  const stored = loadStoredCashFlowTransactions(db, flavor, startDate, endDate);
  if (stored.length > 0) return { flows: stored, historyPresent: true };

  const inferred = inferCashFlowsFromBalances(db, flavor, startDate, endDate);
  if (inferred.historyPresent) return inferred;

  const manual = loadManualBalanceDeltas(db, flavor, startDate, endDate);
  if (manual.length > 0) return { flows: manual, historyPresent: true };

  return { flows: [], historyPresent: false };
}

function loadStoredCashFlowTransactions(
  db: Database.Database,
  flavor: FlavorId,
  startDate: string,
  endDate: string,
): ExternalCashFlow[] {
  const types = [...CASH_FLOW_TYPES];
  const placeholders = types.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `
      SELECT b.trade_date AS date, b.net_amount AS amount
      FROM broker_transactions b
      JOIN accounts a ON a.id = b.account_id
      WHERE b.trade_date >= ? AND b.trade_date <= ?
        AND b.transaction_type IN (${placeholders})
        AND ${allSyncedAccountsWhereSql(flavor, "a")}
    `,
    )
    .all(startDate, endDate, ...types) as Array<{ date: string; amount: number | null }>;

  const byDate = new Map<string, number>();
  for (const row of rows) {
    if (row.amount == null || !Number.isFinite(row.amount)) continue;
    const date = ymd(row.date);
    byDate.set(date, (byDate.get(date) ?? 0) + row.amount);
  }
  return [...byDate.entries()].map(([date, amount]) => ({ date, amount })).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * When cash-flow tickets were never synced, infer deposits/withdrawals from
 * Schwab cash-balance changes minus TRADE (and dividend) cash impact.
 */
function inferCashFlowsFromBalances(
  db: Database.Database,
  flavor: FlavorId,
  startDate: string,
  endDate: string,
): { flows: ExternalCashFlow[]; historyPresent: boolean } {
  const cashRows = db
    .prepare(
      `
      SELECT av.account_id AS accountId, av.as_of AS asOf, av.cash_value AS cash
      FROM account_value_points av
      JOIN accounts a ON a.id = av.account_id
      WHERE a.id LIKE 'schwab_%'
        AND av.cash_value IS NOT NULL
        AND ${allSyncedAccountsWhereSql(flavor, "a")}
      ORDER BY av.account_id ASC, av.as_of ASC
    `,
    )
    .all() as Array<{ accountId: string; asOf: string; cash: number }>;

  if (cashRows.length < 2) return { flows: [], historyPresent: false };

  const tradeRows = db
    .prepare(
      `
      SELECT b.account_id AS accountId, b.trade_date AS date, b.transaction_type AS type, b.net_amount AS amount
      FROM broker_transactions b
      JOIN accounts a ON a.id = b.account_id
      WHERE b.trade_date >= ? AND b.trade_date <= ?
        AND ${allSyncedAccountsWhereSql(flavor, "a")}
    `,
    )
    .all(startDate, endDate) as Array<{ accountId: string; date: string; type: string | null; amount: number | null }>;

  const tradeByAccountDate = new Map<string, number>();
  for (const row of tradeRows) {
    const type = (row.type ?? "").toUpperCase();
    if (type !== TRADE_TYPE && !DIVIDEND_TYPES.has(type)) continue;
    if (row.amount == null || !Number.isFinite(row.amount)) continue;
    const key = `${row.accountId}|${ymd(row.date)}`;
    tradeByAccountDate.set(key, (tradeByAccountDate.get(key) ?? 0) + row.amount);
  }

  const lastCash = new Map<string, { date: string; cash: number }>();
  const byDate = new Map<string, number>();
  let sawSpan = false;
  for (const row of cashRows) {
    const date = ymd(row.asOf);
    const prev = lastCash.get(row.accountId);
    lastCash.set(row.accountId, { date, cash: row.cash });
    if (!prev) continue;
    if (date < startDate || date > endDate) continue;
    sawSpan = true;
    const tradeNet = tradeByAccountDate.get(`${row.accountId}|${date}`) ?? 0;
    const inferred = row.cash - prev.cash - tradeNet;
    if (Math.abs(inferred) < 1) continue;
    byDate.set(date, (byDate.get(date) ?? 0) + inferred);
  }

  const flows = [...byDate.entries()].map(([date, amount]) => ({ date, amount })).sort((a, b) => a.date.localeCompare(b.date));
  return { flows, historyPresent: sawSpan };
}

/** Manual / 529 funding: snapshot cash (or total MV if no cash row) deltas between consecutive snapshots. */
function loadManualBalanceDeltas(
  db: Database.Database,
  flavor: FlavorId,
  startDate: string,
  endDate: string,
): ExternalCashFlow[] {
  const rows = db
    .prepare(
      `
      SELECT hs.account_id AS accountId, hs.as_of AS asOf, hs.id AS snapshotId
      FROM holding_snapshots hs
      JOIN accounts a ON a.id = hs.account_id
      WHERE a.id LIKE 'manual_%'
        AND ${allSyncedAccountsWhereSql(flavor, "a")}
      ORDER BY hs.account_id ASC, hs.as_of ASC
    `,
    )
    .all() as Array<{ accountId: string; asOf: string; snapshotId: string }>;

  const cashStmt = db.prepare(
    `
    SELECT COALESCE(SUM(COALESCE(p.market_value, p.quantity, 0)), 0) AS cash
    FROM positions p
    JOIN securities s ON s.id = p.security_id
    WHERE p.snapshot_id = ? AND s.security_type = 'cash'
  `,
  );
  const totalStmt = db.prepare(
    `
    SELECT COALESCE(SUM(COALESCE(p.market_value, p.price * p.quantity, 0)), 0) AS mv
    FROM positions p
    WHERE p.snapshot_id = ?
  `,
  );

  const last = new Map<string, { date: string; cash: number; total: number }>();
  const byDate = new Map<string, number>();
  for (const row of rows) {
    const date = ymd(row.asOf);
    const cash = (cashStmt.get(row.snapshotId) as { cash: number }).cash;
    const total = (totalStmt.get(row.snapshotId) as { mv: number }).mv;
    const prev = last.get(row.accountId);
    last.set(row.accountId, { date, cash, total });
    if (!prev) continue;
    if (date < startDate || date > endDate) continue;
    const cashDelta = cash - prev.cash;
    const totalDelta = total - prev.total;
    const flow = Math.abs(cashDelta) >= 1 ? cashDelta : totalDelta;
    if (Math.abs(flow) < 1) continue;
    byDate.set(date, (byDate.get(date) ?? 0) + flow);
  }
  return [...byDate.entries()].map(([date, amount]) => ({ date, amount })).sort((a, b) => a.date.localeCompare(b.date));
}
