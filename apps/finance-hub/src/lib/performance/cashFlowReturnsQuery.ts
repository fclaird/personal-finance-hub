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

const INTERNAL_CASH_TYPES = new Set([
  "TRADE",
  "DIVIDEND_OR_INTEREST",
  "DIVIDEND",
  "INTEREST",
  "RECEIVE_AND_DELIVER",
  "JOURNAL",
]);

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
      SELECT b.account_id AS accountId, b.trade_date AS date, b.net_amount AS amount
      FROM broker_transactions b
      JOIN accounts a ON a.id = b.account_id
      WHERE b.trade_date >= ? AND b.trade_date <= ?
        AND b.transaction_type IN (${placeholders})
        AND ${allSyncedAccountsWhereSql(flavor, "a")}
    `,
    )
    .all(startDate, endDate, ...types) as Array<{ accountId: string; date: string; amount: number | null }>;

  return netHouseholdFlows(
    rows
      .filter((row) => row.amount != null && Number.isFinite(row.amount))
      .map((row) => ({ accountId: row.accountId, date: ymd(row.date), amount: row.amount! })),
  );
}

/**
 * Infer external deposits/withdrawals from end-of-day cash, after removing
 * TRADE / dividend / assignment / journal cash. Same-day opposite moves across
 * household accounts cancel. Cash jumps that dwarf the equity change (option
 * assignment notional) are dropped.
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
      SELECT av.account_id AS accountId, av.as_of AS asOf, av.cash_value AS cash, av.equity_value AS equity
      FROM account_value_points av
      JOIN accounts a ON a.id = av.account_id
      WHERE a.id LIKE 'schwab_%'
        AND av.cash_value IS NOT NULL
        AND ${allSyncedAccountsWhereSql(flavor, "a")}
      ORDER BY av.account_id ASC, av.as_of ASC
    `,
    )
    .all() as Array<{ accountId: string; asOf: string; cash: number; equity: number | null }>;

  if (cashRows.length < 2) return { flows: [], historyPresent: false };

  const eod = new Map<string, { date: string; cash: number; equity: number | null }>();
  for (const row of cashRows) {
    eod.set(`${row.accountId}|${ymd(row.asOf)}`, {
      date: ymd(row.asOf),
      cash: row.cash,
      equity: row.equity,
    });
  }

  const byAccount = new Map<string, Array<{ date: string; cash: number; equity: number | null }>>();
  for (const [key, point] of eod) {
    const accountId = key.slice(0, key.indexOf("|"));
    const list = byAccount.get(accountId) ?? [];
    list.push(point);
    byAccount.set(accountId, list);
  }
  for (const list of byAccount.values()) list.sort((a, b) => a.date.localeCompare(b.date));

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

  const internalByAccountDate = new Map<string, number>();
  for (const row of tradeRows) {
    const type = (row.type ?? "").toUpperCase();
    if (!INTERNAL_CASH_TYPES.has(type)) continue;
    if (row.amount == null || !Number.isFinite(row.amount)) continue;
    const key = `${row.accountId}|${ymd(row.date)}`;
    internalByAccountDate.set(key, (internalByAccountDate.get(key) ?? 0) + row.amount);
  }

  const accountFlows: Array<{ accountId: string; date: string; amount: number }> = [];
  let sawSpan = false;
  for (const [accountId, points] of byAccount) {
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1]!;
      const cur = points[i]!;
      if (cur.date < startDate || cur.date > endDate) continue;
      sawSpan = true;
      const internal = internalByAccountDate.get(`${accountId}|${cur.date}`) ?? 0;
      const inferred = cur.cash - prev.cash - internal;
      if (Math.abs(inferred) < 1) continue;
      const equityDelta =
        prev.equity != null && cur.equity != null && Number.isFinite(prev.equity) && Number.isFinite(cur.equity)
          ? cur.equity - prev.equity
          : null;
      if (equityDelta != null && Math.abs(inferred) > Math.max(25_000, Math.abs(equityDelta) * 3 + 10_000)) {
        continue;
      }
      accountFlows.push({ accountId, date: cur.date, amount: inferred });
    }
  }

  return { flows: netHouseholdFlows(accountFlows), historyPresent: sawSpan };
}

/** Cancel same-day opposite moves between household accounts, then sum by date. */
export function netHouseholdFlows(
  rows: ReadonlyArray<{ accountId: string; date: string; amount: number }>,
): ExternalCashFlow[] {
  const byDate = new Map<string, number>();
  for (const row of rows) {
    if (!Number.isFinite(row.amount) || row.amount === 0) continue;
    byDate.set(row.date, (byDate.get(row.date) ?? 0) + row.amount);
  }
  return [...byDate.entries()]
    .filter(([, amount]) => Math.abs(amount) >= 1)
    .map(([date, amount]) => ({ date, amount }))
    .sort((a, b) => a.date.localeCompare(b.date));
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
