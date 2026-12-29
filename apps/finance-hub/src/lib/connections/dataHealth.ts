import type Database from "better-sqlite3";

import { bucketFromAccount, accountBucketLabel } from "@/lib/accountBuckets";
import { isAccountInFlavor, PEYTON_ACCOUNT_ID, RORIE_ACCOUNT_ID } from "@/lib/flavors/accounts";
import { latestSnapshotIdForAccount } from "@/lib/holdings/latestSnapshots";
import { readSchwabRefreshStatus } from "@/lib/schwab/refreshStatus";
import { readSyncStamp } from "@/lib/syncStamp";
import { SYNC_STAMP } from "@/lib/syncFreshness";

export type FreshnessRow = {
  id: string;
  label: string;
  asOf: string | null;
  stale: boolean;
  detail: string;
};

export type AccountInventoryRow = {
  accountId: string;
  nickname: string;
  institution: string;
  lastSync: string | null;
  owningFlavor: string;
  bucket: string;
};

export type DataHealthPayload = {
  freshness: FreshnessRow[];
  accounts: AccountInventoryRow[];
  stale: boolean;
};

function owningFlavor(accountId: string): string {
  if (accountId === RORIE_ACCOUNT_ID) return "Rorie";
  if (accountId === PEYTON_ACCOUNT_ID) return "Peyton";
  if (isAccountInFlavor("main", accountId)) return "Main";
  return "Unassigned";
}

function institutionOf(accountId: string, connectionType: string | null): string {
  if (accountId.startsWith("schwab_")) return "Schwab";
  if (accountId.startsWith("manual_")) return "Manual";
  return connectionType || "Unknown";
}

function ageMs(iso: string | null, nowMs: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return nowMs - t;
}

export function loadDataHealth(db: Database.Database, now = new Date()): DataHealthPayload {
  const nowMs = now.getTime();
  const refresh = readSchwabRefreshStatus(db);
  const holdingsAsOf = refresh.holdingsAsOf;
  const txRow = db
    .prepare(`SELECT MAX(trade_date) AS d FROM broker_transactions`)
    .get() as { d: string | null };
  const greeksStamp = readSyncStamp(db, SYNC_STAMP.schwabGreeks);
  const hpi = db.prepare(`SELECT MAX(fetched_at) AS fetchedAt FROM hpi_observations`).get() as {
    fetchedAt: string | null;
  };
  const manualSnap = db
    .prepare(
      `
      SELECT MAX(hs.as_of) AS asOf
      FROM holding_snapshots hs
      JOIN accounts a ON a.id = hs.account_id
      WHERE a.id LIKE 'manual_%'
    `,
    )
    .get() as { asOf: string | null };

  const holdingsAge = ageMs(holdingsAsOf, nowMs);
  const holdingsStale = holdingsAge == null || holdingsAge > refresh.staleThresholdMs * 30;
  const txStale = !txRow.d;
  const greeksAge = ageMs(greeksStamp, nowMs);
  const greeksStale = greeksAge == null || greeksAge > 24 * 60 * 60 * 1000;
  const hpiAge = ageMs(hpi.fetchedAt, nowMs);
  const hpiStale = hpiAge == null || hpiAge > 45 * 24 * 60 * 60 * 1000;
  const manualAge = ageMs(manualSnap.asOf, nowMs);
  const manualStale = manualSnap.asOf != null && manualAge != null && manualAge > 45 * 24 * 60 * 60 * 1000;

  const freshness: FreshnessRow[] = [
    {
      id: "schwab-holdings",
      label: "Schwab holdings",
      asOf: holdingsAsOf,
      stale: holdingsStale,
      detail: holdingsAsOf ? "Latest successful holdings refresh" : "No holdings refresh recorded",
    },
    {
      id: "schwab-transactions",
      label: "Schwab transactions",
      asOf: txRow.d,
      stale: txStale,
      detail: txRow.d ? "Latest stored TRADE / dividend row" : "No transactions synced yet",
    },
    {
      id: "schwab-greeks",
      label: "Schwab greeks",
      asOf: greeksStamp,
      stale: greeksStale,
      detail: greeksStamp ? "Last greeks refresh" : "Greeks have not been refreshed",
    },
    {
      id: "fhfa-hpi",
      label: "FHFA HPI",
      asOf: hpi.fetchedAt,
      stale: hpiStale,
      detail: hpi.fetchedAt ? "House-price index download" : "FHFA index has not been downloaded",
    },
    {
      id: "manual-accounts",
      label: "Manual accounts",
      asOf: manualSnap.asOf,
      stale: Boolean(manualStale),
      detail: manualSnap.asOf ? "Latest manual snapshot" : "No manual account snapshots",
    },
  ];

  const accounts = (
    db
      .prepare(
        `
        SELECT a.id, a.name, a.nickname, a.account_bucket AS accountBucket,
               c.type AS connectionType, c.last_sync_at AS lastSync
        FROM accounts a
        LEFT JOIN institution_connections c ON c.id = a.connection_id
        WHERE a.id NOT LIKE 'demo_%'
        ORDER BY a.name
      `,
      )
      .all() as Array<{
      id: string;
      name: string;
      nickname: string | null;
      accountBucket: string | null;
      connectionType: string | null;
      lastSync: string | null;
    }>
  ).map((row) => {
    const snapshotId = latestSnapshotIdForAccount(db, row.id);
    const snap = snapshotId
      ? (db.prepare(`SELECT as_of AS asOf FROM holding_snapshots WHERE id = ?`).get(snapshotId) as { asOf: string } | undefined)
      : undefined;
    return {
      accountId: row.id,
      nickname: (row.nickname ?? "").trim() || row.name,
      institution: institutionOf(row.id, row.connectionType),
      lastSync: snap?.asOf ?? row.lastSync,
      owningFlavor: owningFlavor(row.id),
      bucket: accountBucketLabel(bucketFromAccount(row.name, row.nickname, row.accountBucket)),
    };
  });

  return {
    freshness,
    accounts,
    stale: freshness.some((row) => row.stale),
  };
}
