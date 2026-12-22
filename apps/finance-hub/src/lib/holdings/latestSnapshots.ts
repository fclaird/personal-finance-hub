import type Database from "better-sqlite3";

import type { DataMode } from "@/lib/dataMode";
import type { FlavorId } from "@/lib/flavor";
import { accountsInFlavorAndPosterityWhereSql } from "@/lib/flavors/accounts";

function syncedAccountsBaseWhereSql(alias: string, flavor: FlavorId): string {
  return `${alias}.id NOT LIKE 'demo_%' AND ${accountsInFlavorAndPosterityWhereSql(flavor, alias)}`;
}

export type LatestSnapshotScope = "all_synced" | "schwab_only";

/**
 * Join the newest snapshot for `accountAlias`. Callers must start FROM accounts.
 * Starting FROM holding_snapshots let SQLite scan every snapshot, and the
 * matching positions, even when the join only needed one row per account.
 */
export function latestSnapshotPerAccountJoinSql(hsAlias = "hs", accountAlias = "a"): string {
  return `JOIN holding_snapshots ${hsAlias} ON ${hsAlias}.id = (
    SELECT s_latest.id
    FROM holding_snapshots s_latest
    WHERE s_latest.account_id = ${accountAlias}.id
    ORDER BY s_latest.as_of DESC, s_latest.id DESC
    LIMIT 1
  )`;
}

/** Newest snapshot id for one account. Primary-key / account+as_of seek. */
export function latestSnapshotIdForAccount(db: Database.Database, accountId: string): string | null {
  const row = db
    .prepare(
      `
      SELECT id
      FROM holding_snapshots
      WHERE account_id = ?
      ORDER BY as_of DESC, id DESC
      LIMIT 1
    `,
    )
    .get(accountId) as { id: string } | undefined;
  return row?.id ?? null;
}

/** All synced accounts for a flavor: Schwab, manual, Plaid, etc. (excludes demo; posterity stays out unless the flavor owns it). */
export function allSyncedAccountsWhereSql(flavor: FlavorId, alias = "a"): string {
  return syncedAccountsBaseWhereSql(alias, flavor);
}

/** Schwab broker + manual external accounts for a flavor (REAL data mode; excludes demo; posterity stays out unless the flavor owns it). */
export function syncedBrokerAndManualWhereSql(flavor: FlavorId, alias = "a"): string {
  return `(${alias}.id LIKE 'schwab_%' OR ${alias}.id LIKE 'manual_%') AND ${syncedAccountsBaseWhereSql(alias, flavor)}`;
}

export function latestSnapshotScopeForMode(mode: DataMode): LatestSnapshotScope {
  return mode === "schwab" ? "schwab_only" : "all_synced";
}

export function accountsInDataModeWhereSql(mode: DataMode, flavor: FlavorId, alias = "a"): string {
  return mode === "schwab" ? syncedBrokerAndManualWhereSql(flavor, alias) : allSyncedAccountsWhereSql(flavor, alias);
}

/** Combined flavor + data-mode account filter for analytics and terminal views. */
export function accountsInViewWhereSql(flavor: FlavorId, mode: DataMode, alias = "a"): string {
  return accountsInDataModeWhereSql(mode, flavor, alias);
}

/**
 * Latest holding_snapshot id per account (one row per account).
 * Scoped by flavor and data mode.
 */
export function latestSnapshotIds(
  db: Database.Database,
  scope: LatestSnapshotScope = "all_synced",
  flavor: FlavorId = "main",
): string[] {
  const accountFilter =
    scope === "schwab_only" ? syncedBrokerAndManualWhereSql(flavor, "a") : allSyncedAccountsWhereSql(flavor, "a");

  const accounts = db
    .prepare(
      `
      SELECT a.id AS id
      FROM accounts a
      WHERE ${accountFilter}
      ORDER BY a.name ASC
    `,
    )
    .all() as Array<{ id: string }>;
  const ids: string[] = [];
  for (const account of accounts) {
    const snapshotId = latestSnapshotIdForAccount(db, account.id);
    if (snapshotId) ids.push(snapshotId);
  }
  return ids;
}
