import type Database from "better-sqlite3";

import { bucketFromAccount } from "@/lib/accountBuckets";
import { latestSnapshotIdForAccount } from "@/lib/holdings/latestSnapshots";
import { composeNetWorth } from "@/lib/realEstate/netWorth";
import { currentMonth, loadDashboard } from "@/lib/realEstate/store";
import type { FlavorId } from "@/lib/flavor";
import { isAccountInFlavor } from "@/lib/flavors/accounts";

export type HouseholdNetWorthStrip = {
  brokerage: number;
  retirement: number;
  plan529: number;
  cash: number;
  realEstateEquity: number | null;
  realEstateEstimated: boolean;
  mortgage: number;
  netWorth: number | null;
  liquidCash: number;
  marginCushion: number | null;
  todayMove: number | null;
};

export function loadHouseholdNetWorthStrip(
  db: Database.Database,
  flavor: FlavorId,
  todayMove: number | null,
): HouseholdNetWorthStrip {
  const accounts = db
    .prepare(`SELECT id, name, nickname, account_bucket AS accountBucket FROM accounts WHERE id NOT LIKE 'demo_%'`)
    .all() as Array<{ id: string; name: string; nickname: string | null; accountBucket: string | null }>;

  let brokerage = 0;
  let retirement = 0;
  let plan529 = 0;
  let cash = 0;

  for (const account of accounts) {
    if (!isAccountInFlavor(flavor, account.id) && flavor !== "main") continue;
    if (flavor === "main" && !isAccountInFlavor("main", account.id)) {
      // Main household strip still includes kids / 529 for continuity.
    }
    const snapshotId = latestSnapshotIdForAccount(db, account.id);
    if (!snapshotId) continue;
    const mv = db
      .prepare(`SELECT COALESCE(SUM(COALESCE(market_value, 0)), 0) AS mv FROM positions WHERE snapshot_id = ?`)
      .get(snapshotId) as { mv: number };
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
    const bucket = bucketFromAccount(account.name, account.nickname, account.accountBucket);
    const value = mv.mv ?? 0;
    cash += cashRow.cash ?? 0;
    if (bucket === "brokerage") brokerage += value;
    else if (bucket === "retirement") retirement += value;
    else plan529 += value;
  }

  const investable = brokerage + retirement + plan529;
  let realEstateEquity: number | null = null;
  let mortgage = 0;
  let estimated = false;
  let netWorth: number | null = investable;
  try {
    const dash = loadDashboard(db, investable, currentMonth());
    mortgage = dash.netWorth.mortgage;
    estimated = dash.netWorth.estimated;
    if (dash.netWorth.realEstateAssets != null) {
      realEstateEquity = dash.netWorth.realEstateAssets - mortgage;
    }
    const nw = composeNetWorth(
      investable,
      dash.properties.map((property) => ({
        officialValue: property.officialValue,
        estimatedValue: property.estimatedValue,
        loanBalance: property.loanBalance,
      })),
    );
    netWorth = nw.netWorth ?? investable;
    estimated = nw.estimated;
  } catch {
    netWorth = investable;
  }

  return {
    brokerage,
    retirement,
    plan529,
    cash,
    realEstateEquity,
    realEstateEstimated: estimated,
    mortgage,
    netWorth,
    liquidCash: cash,
    marginCushion: cash,
    todayMove,
  };
}
