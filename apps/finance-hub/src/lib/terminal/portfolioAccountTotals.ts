import type Database from "better-sqlite3";

import { getDb } from "@/lib/db";
import { prepareCached } from "@/lib/dbPragmas";
import { yieldEventLoop } from "@/lib/eventLoopDiag";
import { allSyncedAccountsWhereSql, latestSnapshotPerAccountJoinSql } from "@/lib/holdings/latestSnapshots";
import { POSITION_MARKET_VALUE_SQL } from "@/lib/holdings/positionMarketValue";
import type { FlavorId } from "@/lib/flavor";
import { isAccountInFlavor } from "@/lib/flavors/accounts";
import { buildLiveEquityMarkMap } from "@/lib/market/liveEquityMarks";
import { nyWallTimeMs } from "@/lib/market/futuresGlanceSession";
import { isoDateInUsEastern } from "@/lib/market/glanceSession";
import { isNyseHolidayYmd } from "@/lib/market/usEquitySession";
import {
  markToMarketFund,
  needsPlanFundPricing,
  parseFundStatementBasis,
} from "@/lib/market/planFundPricing";
import { fetchYahooLatestPrices } from "@/lib/market/yahooLatestPrice";
import { isManualAccountId, parseManualPositionMetadata } from "@/lib/manual/manualAccounts";
import { schwabAccountValuesFresh } from "@/lib/schwab/accountValuePoints";
import { pickEquityUsd, pickSchwabPriorDayEquityUsd } from "@/lib/schwab/accountBalances";
import { schwabFetch } from "@/lib/schwab/client";
import { fetchSchwabSessionNetCashFlow } from "@/lib/terminal/portfolioCashFlows";

type SchwabAccountPayload = {
  securitiesAccount: {
    accountId?: string;
    accountNumber?: string;
    currentBalances?: Record<string, unknown>;
  };
};

export type PortfolioAccountTotals = {
  netValue: number;
  priorNetValue: number;
  /** Schwab net cash flow today (negative = net withdrawal). */
  netCashFlow: number;
  /** Liquidation value adjusted for external cash flows (for day return). */
  adjustedNetValue: number;
  schwabCurrent: number;
  schwabPrior: number;
  externalCurrent: number;
  externalPrior: number;
  source: "schwab_live" | "schwab_db";
} & (
  | { dayBaseline: "prior_session" }
  | { dayBaseline: "stale"; staleBaselineYmd: string }
);

function schwabAccountId(sa: SchwabAccountPayload["securitiesAccount"], flavor: FlavorId): string | null {
  const acctIdPart =
    (sa.accountId != null && String(sa.accountId).trim() !== "" ? String(sa.accountId) : null) ??
    (sa.accountNumber != null && String(sa.accountNumber).trim() !== "" ? String(sa.accountNumber) : null);
  if (!acctIdPart) return null;
  const accountId = `schwab_${acctIdPart}`;
  if (!isAccountInFlavor(flavor, accountId)) return null;
  return accountId;
}

function latestAccountValueStmt(db: Database.Database) {
  return prepareCached(
    db,
    "latest_account_value_point",
    `
    SELECT as_of, equity_value, prior_equity_value
    FROM account_value_points
    WHERE account_id = ?
    ORDER BY as_of DESC
    LIMIT 1
  `,
  );
}

export function schwabLiquidationFromDb(
  db: Database.Database,
  flavor: FlavorId = "main",
): { current: number; byAccount: Map<string, number>; asOfByAccount: Map<string, string> } {
  // Primary key is (account_id, as_of). GROUP BY account_id walked every
  // historical minute bucket and blocked the glance warm for hundreds of ms.
  const latest = latestAccountValueStmt(db);
  const byAccount = new Map<string, number>();
  const asOfByAccount = new Map<string, string>();
  let current = 0;
  for (const accountId of listSchwabAccountIds(db, flavor)) {
    const row = latest.get(accountId) as
      | { as_of: string; equity_value: number; prior_equity_value: number | null }
      | undefined;
    if (!row) continue;
    const v = row.equity_value;
    const ts = Date.parse(row.as_of);
    if (!Number.isFinite(v) || !Number.isFinite(ts)) continue;
    byAccount.set(accountId, v);
    asOfByAccount.set(accountId, isoDateInUsEastern(ts));
    current += v;
  }
  return { current, byAccount, asOfByAccount };
}

type SchwabValuePoint = { account_id: string; as_of: string; equity_value: number };

function nextCalendarYmd(ymd: string): string {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  const d = Number(ymd.slice(8, 10));
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/**
 * UTC ms of New York midnight for `ymd`.
 * `nyWallTimeMs(ymd, 0)` is not used: Node 20 reports midnight as hour 24, so that
 * search never matches and the session window misses the day's points.
 */
function nyDateStartMs(ymd: string): number {
  const noon = nyWallTimeMs(ymd, 12 * 60);
  let lo = noon - 18 * 60 * 60 * 1000;
  let hi = noon;
  if (isoDateInUsEastern(lo) === ymd) lo -= 12 * 60 * 60 * 1000;
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (isoDateInUsEastern(mid) === ymd) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** UTC ISO bounds of one New York calendar date. `endIso` is the next midnight. */
function nySessionBoundsIso(sessionYmd: string): { startIso: string; endIso: string } {
  const padMs = 2 * 60 * 1000;
  return {
    startIso: new Date(nyDateStartMs(sessionYmd) - padMs).toISOString(),
    endIso: new Date(nyDateStartMs(nextCalendarYmd(sessionYmd)) + padMs).toISOString(),
  };
}

function listSchwabAccountIds(db: Database.Database, flavor: FlavorId): string[] {
  const rows = db
    .prepare(
      `
      SELECT a.id AS id
      FROM accounts a
      WHERE a.id LIKE 'schwab_%' AND ${allSyncedAccountsWhereSql(flavor, "a")}
    `,
    )
    .all() as Array<{ id: string }>;
  return rows.map((row) => row.id);
}

/**
 * Points whose New York date is `sessionYmd`.
 * The primary key is (account_id, as_of), so each account is a range seek.
 * Loading the whole history and filtering in JS blocked the event loop.
 */
function pointsInSession(
  db: Database.Database,
  accountIds: readonly string[],
  sessionYmd: string,
): SchwabValuePoint[] {
  if (accountIds.length === 0) return [];
  const { startIso, endIso } = nySessionBoundsIso(sessionYmd);
  const stmt = db.prepare(
    `
    SELECT account_id, as_of, equity_value
    FROM account_value_points
    WHERE account_id = ? AND as_of >= ? AND as_of < ?
    ORDER BY as_of ASC
  `,
  );
  const out: SchwabValuePoint[] = [];
  for (const accountId of accountIds) {
    const rows = stmt.all(accountId, startIso, endIso) as SchwabValuePoint[];
    for (const row of rows) {
      const ts = Date.parse(row.as_of);
      if (!Number.isFinite(ts) || !Number.isFinite(row.equity_value)) continue;
      if (isoDateInUsEastern(ts) !== sessionYmd) continue;
      out.push(row);
    }
  }
  return out;
}

async function pointsInSessionYielding(
  db: Database.Database,
  accountIds: readonly string[],
  sessionYmd: string,
): Promise<SchwabValuePoint[]> {
  if (accountIds.length === 0) return [];
  const { startIso, endIso } = nySessionBoundsIso(sessionYmd);
  const stmt = db.prepare(
    `
    SELECT account_id, as_of, equity_value
    FROM account_value_points
    WHERE account_id = ? AND as_of >= ? AND as_of < ?
    ORDER BY as_of ASC
  `,
  );
  const out: SchwabValuePoint[] = [];
  for (const accountId of accountIds) {
    const rows = stmt.all(accountId, startIso, endIso) as SchwabValuePoint[];
    for (const row of rows) {
      const ts = Date.parse(row.as_of);
      if (!Number.isFinite(ts) || !Number.isFinite(row.equity_value)) continue;
      if (isoDateInUsEastern(ts) !== sessionYmd) continue;
      out.push(row);
    }
    await yieldEventLoop();
  }
  return out;
}

function latestPointBeforeSession(
  db: Database.Database,
  accountId: string,
  sessionYmd: string,
  startIso: string,
): SchwabValuePoint | null {
  const stmt = db.prepare(
    `
    SELECT account_id, as_of, equity_value
    FROM account_value_points
    WHERE account_id = ? AND as_of < ?
    ORDER BY as_of DESC
    LIMIT 1
  `,
  );
  let cursor = startIso;
  // The cutoff sits just after midnight, so the newest rows can still be this session.
  for (let i = 0; i < 8; i++) {
    const row = stmt.get(accountId, cursor) as SchwabValuePoint | undefined;
    if (!row) return null;
    const ts = Date.parse(row.as_of);
    if (!Number.isFinite(ts) || !Number.isFinite(row.equity_value)) return null;
    if (isoDateInUsEastern(ts) < sessionYmd) return row;
    cursor = row.as_of;
  }
  return null;
}

export function schwabLiquidationOnSession(
  db: Database.Database,
  sessionYmd: string,
  flavor: FlavorId = "main",
): { prior: number; byAccount: Map<string, number> } {
  const best = new Map<string, { ts: number; value: number }>();
  for (const row of pointsInSession(db, listSchwabAccountIds(db, flavor), sessionYmd)) {
    const ts = Date.parse(row.as_of);
    const prev = best.get(row.account_id);
    if (!prev || ts >= prev.ts) best.set(row.account_id, { ts, value: row.equity_value });
  }

  const byAccount = new Map<string, number>();
  let prior = 0;
  for (const [accountId, row] of best) {
    byAccount.set(accountId, row.value);
    prior += row.value;
  }
  return { prior, byAccount };
}

export function schwabLiquidationBeforeYmd(
  db: Database.Database,
  sessionYmd: string,
  flavor: FlavorId = "main",
): { byAccount: Map<string, { value: number; asOfYmd: string }> } {
  // A little past midnight so a timestamp without milliseconds still sorts before the cutoff.
  const cutoffIso = new Date(nyDateStartMs(sessionYmd) + 2 * 60 * 1000).toISOString();
  const byAccount = new Map<string, { value: number; asOfYmd: string }>();
  for (const accountId of listSchwabAccountIds(db, flavor)) {
    const row = latestPointBeforeSession(db, accountId, sessionYmd, cutoffIso);
    if (!row) continue;
    const ts = Date.parse(row.as_of);
    byAccount.set(accountId, { value: row.equity_value, asOfYmd: isoDateInUsEastern(ts) });
  }
  return { byAccount };
}

/** Manual, Plaid, and other non-Schwab accounts from latest holding snapshots. */
export function externalMarketValueFromDb(db: Database.Database, priorSessionYmd: string, flavor: FlavorId = "main"): {
  current: number;
  prior: number;
} {
  const currentRow = db
    .prepare(
      `
      SELECT COALESCE(SUM(${POSITION_MARKET_VALUE_SQL}), 0) AS mv
      FROM accounts a
      ${latestSnapshotPerAccountJoinSql("hs")}
      JOIN positions p ON p.snapshot_id = hs.id
      WHERE a.id NOT LIKE 'schwab_%'
        AND ${allSyncedAccountsWhereSql(flavor, "a")}
    `,
    )
    .get() as { mv: number } | undefined;

  const priorSnapIds = latestExternalSnapshotIdsOnSession(db, priorSessionYmd, flavor);
  const priorRow =
    priorSnapIds.length === 0
      ? undefined
      : (db
          .prepare(
            `
      SELECT COALESCE(SUM(${POSITION_MARKET_VALUE_SQL}), 0) AS mv
      FROM positions p
      WHERE p.snapshot_id IN (SELECT value FROM json_each(@snaps))
    `,
          )
          .get({ snaps: JSON.stringify(priorSnapIds) }) as { mv: number } | undefined);

  const current = currentRow?.mv ?? 0;
  const priorRaw = priorRow?.mv;
  // SUM() is 0 when no prior snapshot exists — must not treat as "$0 external yesterday".
  const prior =
    priorRaw != null && Number.isFinite(priorRaw) && priorRaw > 0 ? priorRaw : current;
  return {
    current: Number.isFinite(current) ? current : 0,
    prior: Number.isFinite(prior) ? prior : current,
  };
}

function latestExternalSnapshotIdsOnSession(
  db: Database.Database,
  sessionYmd: string,
  flavor: FlavorId,
): string[] {
  const { startIso, endIso } = nySessionBoundsIso(sessionYmd);
  const accounts = db
    .prepare(
      `
      SELECT a.id AS id
      FROM accounts a
      WHERE a.id NOT LIKE 'schwab_%'
        AND ${allSyncedAccountsWhereSql(flavor, "a")}
    `,
    )
    .all() as Array<{ id: string }>;
  const snapsStmt = db.prepare(
    `
    SELECT id AS snapshot_id, as_of
    FROM holding_snapshots
    WHERE account_id = ? AND as_of >= ? AND as_of < ?
    ORDER BY as_of ASC
  `,
  );

  const best = new Map<string, { snapshotId: string; ts: number }>();
  for (const account of accounts) {
    const snaps = snapsStmt.all(account.id, startIso, endIso) as Array<{ snapshot_id: string; as_of: string }>;
    for (const snap of snaps) {
      const ts = Date.parse(snap.as_of);
      if (!Number.isFinite(ts) || isoDateInUsEastern(ts) !== sessionYmd) continue;
      const prev = best.get(account.id);
      if (!prev || ts >= prev.ts) best.set(account.id, { snapshotId: snap.snapshot_id, ts });
    }
  }
  return [...best.values()].map((row) => row.snapshotId);
}

export type ExternalPositionRow = {
  accountId: string;
  accountBucket: string | null;
  securityType: string;
  symbol: string | null;
  metadataJson: string | null;
  quantity: number | null;
  price: number | null;
  marketValue: number | null;
};

function listExternalPositions(db: Database.Database, snapshotIds: string[]): ExternalPositionRow[] {
  if (snapshotIds.length === 0) return [];
  return db
    .prepare(
      `
      SELECT
        a.id AS accountId,
        a.account_bucket AS accountBucket,
        s.security_type AS securityType,
        s.symbol AS symbol,
        p.metadata_json AS metadataJson,
        p.quantity AS quantity,
        p.price AS price,
        p.market_value AS marketValue
      FROM positions p
      JOIN holding_snapshots hs ON hs.id = p.snapshot_id
      JOIN accounts a ON a.id = hs.account_id
      JOIN securities s ON s.id = p.security_id
      WHERE p.snapshot_id IN (SELECT value FROM json_each(@snaps))
    `,
    )
    .all({ snaps: JSON.stringify(snapshotIds) }) as ExternalPositionRow[];
}

export function effectiveExternalPositionMv(row: ExternalPositionRow, navMap: Map<string, number>): number {
  const isManual = isManualAccountId(row.accountId) || parseManualPositionMetadata(row.metadataJson) != null;
  const manualMeta = parseManualPositionMetadata(row.metadataJson);
  const planFund = needsPlanFundPricing(isManual, row.securityType, row.accountBucket);
  const fundBasis = parseFundStatementBasis(manualMeta);
  if (planFund && fundBasis) {
    const sym = (row.symbol ?? "").trim().toUpperCase();
    const nav = sym ? navMap.get(sym) : undefined;
    if (nav != null && Number.isFinite(nav) && nav > 0) {
      return markToMarketFund(fundBasis, nav);
    }
  }
  const mv = row.marketValue;
  if (mv != null && Number.isFinite(mv)) return mv;
  return (row.price ?? 0) * (row.quantity ?? 0);
}

export function sumExternalPositionsWithNav(rows: ExternalPositionRow[], navMap: Map<string, number>): number {
  let sum = 0;
  for (const row of rows) sum += effectiveExternalPositionMv(row, navMap);
  return sum;
}

function loadFundNavOnOrBefore(db: Database.Database, symbols: Iterable<string>, ymd: string): Map<string, number> {
  const keys = [...new Set([...symbols].map((s) => s.trim().toUpperCase()).filter(Boolean))];
  if (keys.length === 0) return new Map();
  const stmt = db.prepare(
    `
    SELECT date, close
    FROM price_points
    WHERE provider = ? AND symbol = ? AND date <= ?
    ORDER BY date DESC
    LIMIT 1
  `,
  );
  const out = new Map<string, number>();
  for (const sym of keys) {
    const yahoo = stmt.get("yahoo", sym, ymd) as { date: string; close: number } | undefined;
    const schwab = stmt.get("schwab", sym, ymd) as { date: string; close: number } | undefined;
    const row =
      yahoo && schwab ? (yahoo.date >= schwab.date ? yahoo : schwab) : (yahoo ?? schwab);
    if (row?.close != null && Number.isFinite(row.close) && row.close > 0) out.set(sym, row.close);
  }
  return out;
}

function collectPlanFundSymbols(rows: ExternalPositionRow[]): Set<string> {
  const symbols = new Set<string>();
  for (const row of rows) {
    const isManual = isManualAccountId(row.accountId) || parseManualPositionMetadata(row.metadataJson) != null;
    if (!needsPlanFundPricing(isManual, row.securityType, row.accountBucket)) continue;
    const sym = (row.symbol ?? "").trim().toUpperCase();
    if (sym) symbols.add(sym);
  }
  return symbols;
}

/** External totals with 529/plan fund mark-to-market (matches `/api/positions` in-memory MV). */
export async function resolveExternalMarketValue(
  db: Database.Database,
  priorSessionYmd: string,
  flavor: FlavorId = "main",
): Promise<{ current: number; prior: number }> {
  const raw = externalMarketValueFromDb(db, priorSessionYmd, flavor);
  const currentSnapIds = (
    db
      .prepare(
        `
      SELECT hs.id AS snapshot_id
      FROM accounts a
      ${latestSnapshotPerAccountJoinSql("hs")}
      WHERE a.id NOT LIKE 'schwab_%'
        AND ${allSyncedAccountsWhereSql(flavor, "a")}
    `,
      )
      .all() as Array<{ snapshot_id: string }>
  ).map((row) => row.snapshot_id);
  const priorSnapIds = latestExternalSnapshotIdsOnSession(db, priorSessionYmd, flavor);
  const currentRows = listExternalPositions(db, currentSnapIds);
  const priorRows = listExternalPositions(db, priorSnapIds);
  const planFundSymbols = collectPlanFundSymbols([...currentRows, ...priorRows]);
  if (planFundSymbols.size === 0) return raw;

  try {
    const schwabMarks = await buildLiveEquityMarkMap(planFundSymbols);
    const yahooMarks = await fetchYahooLatestPrices(planFundSymbols);
    const currentNavMap = new Map<string, number>();
    for (const sym of planFundSymbols) {
      const px = schwabMarks.get(sym) ?? yahooMarks.get(sym);
      if (px != null && Number.isFinite(px) && px > 0) currentNavMap.set(sym, px);
    }
    const priorNavMap = loadFundNavOnOrBefore(db, planFundSymbols, priorSessionYmd);
    for (const sym of planFundSymbols) {
      if (!priorNavMap.has(sym) && currentNavMap.has(sym)) priorNavMap.set(sym, currentNavMap.get(sym)!);
    }
    const current = sumExternalPositionsWithNav(currentRows, currentNavMap);
    const priorRaw = priorSnapIds.length === 0 ? 0 : sumExternalPositionsWithNav(priorRows, priorNavMap);
    const prior = priorRaw > 0 ? priorRaw : current;
    return {
      current: Number.isFinite(current) ? current : raw.current,
      prior: Number.isFinite(prior) ? prior : raw.prior,
    };
  } catch {
    return raw;
  }
}

export async function fetchSchwabLiquidationLive(flavor: FlavorId = "main"): Promise<{
  byAccount: Map<string, { current: number; prior: number | null }>;
  current: number;
  prior: number | null;
} | null> {
  try {
    const accounts = await schwabFetch<SchwabAccountPayload[]>("accounts");
    const byAccount = new Map<string, { current: number; prior: number | null }>();
    let current = 0;
    let prior = 0;
    let accountsWithPrior = 0;
    for (const a of accounts) {
      const accountId = schwabAccountId(a.securitiesAccount, flavor);
      if (!accountId) continue;
      const equity = pickEquityUsd(a.securitiesAccount.currentBalances);
      if (equity == null || !Number.isFinite(equity) || equity <= 0) continue;
      const prev = pickSchwabPriorDayEquityUsd(a.securitiesAccount.currentBalances);
      byAccount.set(accountId, { current: equity, prior: prev });
      current += equity;
      if (prev != null && Number.isFinite(prev) && prev > 0) {
        prior += prev;
        accountsWithPrior += 1;
      }
    }
    if (current <= 0 || byAccount.size === 0) return null;
    return {
      byAccount,
      current,
      prior: accountsWithPrior === byAccount.size ? prior : null,
    };
  } catch {
    return null;
  }
}

/** Latest stored Schwab prior-day equity per account (from the most recent sync). */
export function schwabPriorEquityFromLatestSync(db: Database.Database, flavor: FlavorId = "main"): {
  prior: number;
  byAccount: Map<string, number>;
  asOfByAccount: Map<string, string>;
} {
  const latest = latestAccountValueStmt(db);
  const byAccount = new Map<string, number>();
  const asOfByAccount = new Map<string, string>();
  let prior = 0;
  for (const accountId of listSchwabAccountIds(db, flavor)) {
    const row = latest.get(accountId) as
      | { as_of: string; equity_value: number; prior_equity_value: number | null }
      | undefined;
    if (!row) continue;
    const v = row.prior_equity_value;
    const ts = Date.parse(row.as_of);
    if (v == null || !Number.isFinite(v) || v <= 0 || !Number.isFinite(ts)) continue;
    byAccount.set(accountId, v);
    asOfByAccount.set(accountId, isoDateInUsEastern(ts));
    prior += v;
  }
  return { prior, byAccount, asOfByAccount };
}

export type SchwabDayBaseline = {
  current: number;
  prior: number;
} & ({ status: "prior_session" } | { status: "stale"; staleBaselineYmd: string });

type AccountPrior =
  | { kind: "session"; value: number }
  | { kind: "broker"; value: number }
  | { kind: "stale"; value: number; asOfYmd: string }
  | { kind: "carried"; value: number };

function pickAccountPrior(args: {
  current: number;
  updatedToday: boolean;
  sessionPoint: number | undefined;
  brokerPrior: number | null;
  stale: { value: number; asOfYmd: string } | undefined;
}): AccountPrior {
  if (args.sessionPoint != null && Number.isFinite(args.sessionPoint) && args.sessionPoint > 0) {
    return { kind: "session", value: args.sessionPoint };
  }
  if (args.brokerPrior != null && Number.isFinite(args.brokerPrior) && args.brokerPrior > 0) {
    return { kind: "broker", value: args.brokerPrior };
  }
  if (args.updatedToday && args.stale != null && Number.isFinite(args.stale.value) && args.stale.value > 0) {
    return { kind: "stale", value: args.stale.value, asOfYmd: args.stale.asOfYmd };
  }
  return { kind: "carried", value: args.current };
}

export function resolveStoredSchwabBaseline(
  db: Database.Database,
  sessionYmd: string,
  priorSessionYmd: string,
  flavor: FlavorId = "main",
  live: Awaited<ReturnType<typeof fetchSchwabLiquidationLive>> = null,
): SchwabDayBaseline {
  const dbCurrent = schwabLiquidationFromDb(db, flavor);
  const dbPrior = schwabLiquidationOnSession(db, priorSessionYmd, flavor);
  const dbPriorEquity = schwabPriorEquityFromLatestSync(db, flavor);
  const dbStale = schwabLiquidationBeforeYmd(db, sessionYmd, flavor);
  const accountIds = new Set<string>([
    ...dbCurrent.byAccount.keys(),
    ...dbPrior.byAccount.keys(),
    ...dbPriorEquity.byAccount.keys(),
    ...dbStale.byAccount.keys(),
    ...(live?.byAccount.keys() ?? []),
  ]);

  let current = 0;
  let prior = 0;
  let staleBaselineYmd: string | null = null;
  for (const accountId of accountIds) {
    const liveEntry = live?.byAccount.get(accountId);
    const cur = liveEntry?.current ?? dbCurrent.byAccount.get(accountId);
    if (cur == null || !Number.isFinite(cur) || cur <= 0) continue;
    const latestYmd = dbCurrent.asOfByAccount.get(accountId) ?? null;
    const equityAsOf = dbPriorEquity.asOfByAccount.get(accountId);
    const storedBrokerPrior = equityAsOf === sessionYmd ? dbPriorEquity.byAccount.get(accountId) : undefined;
    const picked = pickAccountPrior({
      current: cur,
      updatedToday: liveEntry != null || latestYmd === sessionYmd,
      sessionPoint: dbPrior.byAccount.get(accountId),
      brokerPrior: liveEntry?.prior ?? storedBrokerPrior ?? null,
      stale: dbStale.byAccount.get(accountId),
    });
    if (picked.kind === "stale" && (staleBaselineYmd == null || picked.asOfYmd < staleBaselineYmd)) {
      staleBaselineYmd = picked.asOfYmd;
    }
    current += cur;
    prior += picked.value;
  }

  if (staleBaselineYmd != null) {
    return { current, prior, status: "stale", staleBaselineYmd };
  }
  return { current, prior, status: "prior_session" };
}

/** Intraday Schwab liquidation totals for one NY session day (for portfolio sparklines). */
function totalsFromSessionPoints(rows: SchwabValuePoint[]): Array<{ asOf: string; tsMs: number; total: number }> {
  const byAsOf = new Map<string, number>();
  for (const row of rows) {
    byAsOf.set(row.as_of, (byAsOf.get(row.as_of) ?? 0) + row.equity_value);
  }
  return [...byAsOf.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .filter(([, total]) => Number.isFinite(total) && total > 0)
    .map(([asOf, total]) => ({
      asOf,
      tsMs: Date.parse(asOf),
      total,
    }))
    .filter((row) => Number.isFinite(row.tsMs));
}

export function schwabIntradayTotalsFromDb(
  db: Database.Database,
  sessionYmd: string,
  flavor: FlavorId = "main",
): Array<{ asOf: string; tsMs: number; total: number }> {
  return totalsFromSessionPoints(pointsInSession(db, listSchwabAccountIds(db, flavor), sessionYmd));
}

export async function schwabIntradayTotalsFromDbYielding(
  db: Database.Database,
  sessionYmd: string,
  flavor: FlavorId = "main",
): Promise<Array<{ asOf: string; tsMs: number; total: number }>> {
  return totalsFromSessionPoints(await pointsInSessionYielding(db, listSchwabAccountIds(db, flavor), sessionYmd));
}

export async function resolvePortfolioAccountTotals(
  sessionYmd: string,
  priorSessionYmd: string,
  db: Database.Database = getDb(),
  flavor: FlavorId = "main",
): Promise<PortfolioAccountTotals | null> {
  const live = schwabAccountValuesFresh(db) ? null : await fetchSchwabLiquidationLive(flavor);
  await yieldEventLoop();
  const schwabTotals = resolveStoredSchwabBaseline(db, sessionYmd, priorSessionYmd, flavor, live);
  await yieldEventLoop();
  const external = await resolveExternalMarketValue(db, priorSessionYmd, flavor);
  await yieldEventLoop();

  const schwabCurrent = schwabTotals.current;
  if (schwabCurrent <= 0 && external.current <= 0) return null;

  const schwabPrior = schwabTotals.prior > 0 ? schwabTotals.prior : schwabCurrent;

  const netValue = schwabCurrent + external.current;
  const priorNetValue = schwabPrior + external.prior;
  if (priorNetValue <= 0 || netValue <= 0) return null;

  let netCashFlow = 0;
  try {
    // DB-fresh path sets live to null, but withdrawals still have to adjust day return.
    netCashFlow = await fetchSchwabSessionNetCashFlow(sessionYmd, db, flavor);
  } catch {
    netCashFlow = 0;
  }
  const adjustedNetValue = netValue - netCashFlow;

  return {
    netValue,
    priorNetValue,
    netCashFlow,
    adjustedNetValue,
    schwabCurrent,
    schwabPrior,
    externalCurrent: external.current,
    externalPrior: external.prior,
    source: live != null ? "schwab_live" : "schwab_db",
    ...(schwabTotals.status === "stale"
      ? { dayBaseline: "stale" as const, staleBaselineYmd: schwabTotals.staleBaselineYmd }
      : { dayBaseline: "prior_session" as const }),
  };
}

export function priorNySessionYmd(sessionYmd: string): string {
  const d = new Date(`${sessionYmd}T12:00:00-05:00`);
  for (let i = 0; i < 14; i++) {
    d.setDate(d.getDate() - 1);
    const ymd = isoDateInUsEastern(d.getTime());
    const weekday = new Date(`${ymd}T12:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    if (isNyseHolidayYmd(ymd)) continue;
    return ymd;
  }
  return sessionYmd;
}
