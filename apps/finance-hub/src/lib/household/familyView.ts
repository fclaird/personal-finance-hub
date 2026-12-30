import type Database from "better-sqlite3";

import { bucketFromAccount } from "@/lib/accountBuckets";
import { RORIE_ACCOUNT_ID, PEYTON_ACCOUNT_ID } from "@/lib/flavors/registry";
import { posteritySnapshotSummary } from "@/lib/posteritySnapshot";

export type FamilySleeveId = "rorie" | "peyton" | "vanguard_529";

export type FamilyAllocationSlice = {
  label: string;
  marketValue: number;
  weight: number;
};

export type FamilySleeve = {
  id: FamilySleeveId;
  label: string;
  accountId: string | null;
  flavorHref: string | null;
  totalValue: number;
  cash: number;
  asOf: string | null;
  allocation: FamilyAllocationSlice[];
};

function latestSnapshot(db: Database.Database, accountId: string): { snapshotId: string; asOf: string } | null {
  const snap = db
    .prepare(
      `
      SELECT id AS snapshotId, as_of AS asOf
      FROM holding_snapshots
      WHERE account_id = ?
      ORDER BY as_of DESC, id DESC
      LIMIT 1
    `,
    )
    .get(accountId) as { snapshotId: string; asOf: string } | undefined;
  return snap ?? null;
}

function allocationForSnapshot(db: Database.Database, snapshotId: string, total: number): FamilyAllocationSlice[] {
  const rows = db
    .prepare(
      `
      SELECT COALESCE(s.security_type, 'other') AS securityType,
             COALESCE(SUM(COALESCE(p.market_value, 0)), 0) AS mv
      FROM positions p
      JOIN securities s ON s.id = p.security_id
      WHERE p.snapshot_id = ?
      GROUP BY COALESCE(s.security_type, 'other')
    `,
    )
    .all(snapshotId) as Array<{ securityType: string; mv: number }>;
  return rows
    .map((row) => ({
      label: row.securityType,
      marketValue: row.mv,
      weight: total > 0 ? row.mv / total : 0,
    }))
    .sort((a, b) => b.marketValue - a.marketValue);
}

function sleeveFromAccount(
  db: Database.Database,
  id: FamilySleeveId,
  label: string,
  accountId: string,
  flavorHref: string | null,
): FamilySleeve {
  const summary = posteritySnapshotSummary(db, accountId);
  const snap = latestSnapshot(db, accountId);
  return {
    id,
    label,
    accountId,
    flavorHref,
    totalValue: summary.totalAccountValue,
    cash: summary.cashBalance,
    asOf: summary.asOf,
    allocation: snap ? allocationForSnapshot(db, snap.snapshotId, summary.totalAccountValue) : [],
  };
}

function findVanguard529AccountId(db: Database.Database): string | null {
  const rows = db
    .prepare(`SELECT id, name, nickname, account_bucket AS accountBucket FROM accounts`)
    .all() as Array<{ id: string; name: string; nickname: string | null; accountBucket: string | null }>;
  const match = rows.find((row) => {
    const bucket = bucketFromAccount(row.name, row.nickname, row.accountBucket);
    if (bucket !== "529") return false;
    const hay = `${row.name} ${row.nickname ?? ""} ${row.id}`.toLowerCase();
    return hay.includes("vanguard") || hay.includes("529") || row.id.startsWith("manual_");
  });
  return match?.id ?? rows.find((row) => bucketFromAccount(row.name, row.nickname, row.accountBucket) === "529")?.id ?? null;
}

/** Unified Family / Kids view: Rorie, Peyton, and the Vanguard 529. Does not reassign account IDs. */
export function loadFamilyView(db: Database.Database): FamilySleeve[] {
  const sleeves: FamilySleeve[] = [
    sleeveFromAccount(db, "rorie", "Rorie", RORIE_ACCOUNT_ID, "/terminal?flavor=rorie"),
    sleeveFromAccount(db, "peyton", "Peyton", PEYTON_ACCOUNT_ID, "/terminal?flavor=peyton"),
  ];
  const planId = findVanguard529AccountId(db);
  if (planId) {
    sleeves.push(sleeveFromAccount(db, "vanguard_529", "Vanguard 529", planId, null));
  } else {
    sleeves.push({
      id: "vanguard_529",
      label: "Vanguard 529",
      accountId: null,
      flavorHref: null,
      totalValue: 0,
      cash: 0,
      asOf: null,
      allocation: [],
    });
  }
  return sleeves;
}
