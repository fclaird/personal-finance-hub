import type Database from "better-sqlite3";

import { bucketFromAccount, accountBucketLabel } from "@/lib/accountBuckets";
import { taxBucketFromAccount } from "@/lib/tax/taxScope";
import { latestSnapshotIdForAccount } from "@/lib/holdings/latestSnapshots";
import { composeNetWorth } from "@/lib/realEstate/netWorth";
import { loadDashboard, currentMonth } from "@/lib/realEstate/store";
import { getUnderlyingExposureRollup } from "@/lib/analytics/optionsExposure";

export type ContinuityAccountRow = {
  accountId: string;
  nickname: string;
  institution: string;
  purpose: string;
  taxType: string;
  marketValue: number;
  asOf: string | null;
};

export type ContinuityExposure = {
  symbol: string;
  marketValue: number;
};

export type FamilyContinuitySnapshot = {
  asOf: string;
  brokerage: number;
  retirement: number;
  plan529: number;
  cash: number;
  realEstateEquity: number | null;
  realEstateEstimated: boolean;
  mortgage: number;
  householdNetWorth: number | null;
  accounts: ContinuityAccountRow[];
  topExposures: ContinuityExposure[];
};

function institutionForAccount(id: string, connectionType: string | null): string {
  if (id.startsWith("schwab_")) return "Schwab";
  if (id.startsWith("manual_")) return "Manual";
  if ((connectionType ?? "").toLowerCase().includes("plaid")) return "Plaid";
  return connectionType || "Unknown";
}

export function buildFamilyContinuitySnapshot(db: Database.Database, asOfYmd: string): FamilyContinuitySnapshot {
  const accounts = db
    .prepare(
      `
      SELECT a.id, a.name, a.nickname, a.account_bucket AS accountBucket, a.type,
             c.type AS connectionType, c.display_name AS connectionName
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
    type: string;
    connectionType: string | null;
    connectionName: string | null;
  }>;

  let brokerage = 0;
  let retirement = 0;
  let plan529 = 0;
  let cash = 0;
  const rows: ContinuityAccountRow[] = [];

  for (const account of accounts) {
    const snapshotId = latestSnapshotIdForAccount(db, account.id);
    let marketValue = 0;
    let asOf: string | null = null;
    if (snapshotId) {
      const snap = db.prepare(`SELECT as_of AS asOf FROM holding_snapshots WHERE id = ?`).get(snapshotId) as
        | { asOf: string }
        | undefined;
      asOf = snap?.asOf ?? null;
      const mv = db
        .prepare(`SELECT COALESCE(SUM(COALESCE(market_value, 0)), 0) AS mv FROM positions WHERE snapshot_id = ?`)
        .get(snapshotId) as { mv: number };
      marketValue = mv.mv ?? 0;
      const cashRow = db
        .prepare(
          `
          SELECT COALESCE(SUM(COALESCE(p.market_value, p.quantity, 0)), 0) AS cash
          FROM positions p
          JOIN securities s ON s.id = p.security_id
          WHERE p.snapshot_id = ? AND s.security_type = 'cash'
        `,
        )
        .get(snapshotId) as { cash: number };
      cash += cashRow.cash ?? 0;
    }
    const bucket = bucketFromAccount(account.name, account.nickname, account.accountBucket);
    if (bucket === "brokerage") brokerage += marketValue;
    else if (bucket === "retirement") retirement += marketValue;
    else plan529 += marketValue;
    const tax = taxBucketFromAccount(account.name, account.nickname, account.accountBucket);
    rows.push({
      accountId: account.id,
      nickname: (account.nickname ?? "").trim() || account.name,
      institution: institutionForAccount(account.id, account.connectionType),
      purpose: accountBucketLabel(bucket),
      taxType: tax === "taxable" ? "Taxable" : "Tax-sheltered",
      marketValue,
      asOf,
    });
  }

  const dash = loadDashboard(db, brokerage + retirement + plan529, currentMonth());
  const realEstateEquity =
    dash.netWorth.realEstateAssets == null ? null : dash.netWorth.realEstateAssets - dash.netWorth.mortgage;
  const nw = composeNetWorth(
    brokerage + retirement + plan529,
    dash.properties.map((property) => ({
      officialValue: property.officialValue,
      estimatedValue: property.estimatedValue,
      loanBalance: property.loanBalance,
    })),
  );

  let topExposures: ContinuityExposure[] = [];
  try {
    const rollup = getUnderlyingExposureRollup("auto", undefined, "main", db);
    topExposures = rollup
      .map((row) => ({ symbol: row.underlyingSymbol, marketValue: row.spotMarketValue + row.syntheticMarketValue }))
      .sort((a, b) => Math.abs(b.marketValue) - Math.abs(a.marketValue))
      .slice(0, 8);
  } catch {
    topExposures = [];
  }

  return {
    asOf: asOfYmd,
    brokerage,
    retirement,
    plan529,
    cash,
    realEstateEquity,
    realEstateEstimated: nw.estimated,
    mortgage: dash.netWorth.mortgage,
    householdNetWorth: nw.netWorth,
    accounts: rows,
    topExposures,
  };
}
