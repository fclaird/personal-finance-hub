import type Database from "better-sqlite3";

import { classifyAsset } from "@/lib/analytics/assetClass";
import { bucketFromAccount } from "@/lib/accountBuckets";
import type { DataMode } from "@/lib/dataMode";
import type { FlavorId } from "@/lib/flavor";
import { accountsInViewWhereSql, latestSnapshotPerAccountJoinSql } from "@/lib/holdings/latestSnapshots";
import { POSITION_MARKET_VALUE_SQL } from "@/lib/holdings/positionMarketValue";
import { currentMonth, loadDashboard } from "@/lib/realEstate/store";

import type { PhoneBookRow, PhonePosture } from "@/lib/phoneCharts/protocol";

function roundPct(part: number, whole: number): number {
  if (!(whole > 0) || !Number.isFinite(part) || !Number.isFinite(whole)) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

function finiteMv(value: number | null | undefined): number {
  return value != null && Number.isFinite(value) ? value : 0;
}

/** Top-3 book weights as a 0–100 percentage. Uses `share` fractions already on the phone book. */
export function top3ConcentrationPct(book: readonly PhoneBookRow[]): number {
  const shares = book
    .map((row) => (row.share != null && Number.isFinite(row.share) ? Math.max(0, row.share) : 0))
    .sort((a, b) => b - a);
  const top = shares.slice(0, 3).reduce((sum, share) => sum + share, 0);
  return Math.round(top * 1000) / 10;
}

function householdRealEstateEquity(db: Database.Database): number | null {
  try {
    const table = db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'real_estate_properties'`).get();
    if (!table) return null;
    const dash = loadDashboard(db, 0, currentMonth());
    if (dash.properties.length === 0) return null;
    if (dash.properties.some((property) => property.officialValue == null || !Number.isFinite(property.officialValue))) {
      return null;
    }
    return dash.properties.reduce((sum, property) => sum + (property.officialValue ?? 0) - property.loanBalance, 0);
  } catch {
    return null;
  }
}

/**
 * Household posture as percentages only. Dollar totals stay on the Mac.
 */
export function loadPhonePosture(
  db: Database.Database,
  opts: { flavor: FlavorId; dataMode: DataMode; book: readonly PhoneBookRow[] },
): PhonePosture {
  const rows = db
    .prepare(
      `SELECT a.name AS accountName, a.nickname AS accountNickname, a.account_bucket AS accountBucket,
              s.security_type AS securityType, ${POSITION_MARKET_VALUE_SQL} AS marketValue, p.metadata_json AS metadataJson
       FROM accounts a
       ${latestSnapshotPerAccountJoinSql("hs")}
       JOIN positions p ON p.snapshot_id = hs.id
       JOIN securities s ON s.id = p.security_id
       WHERE ${accountsInViewWhereSql(opts.flavor, opts.dataMode, "a")}`,
    )
    .all() as Array<{
    accountName: string | null;
    accountNickname: string | null;
    accountBucket: string | null;
    securityType: string;
    marketValue: number | null;
    metadataJson: string | null;
  }>;

  let brokerageCash = 0;
  let brokerageInvested = 0;
  let retirement = 0;
  let plan529 = 0;

  for (const row of rows) {
    const mv = finiteMv(row.marketValue);
    const bucket = bucketFromAccount(row.accountName ?? "", row.accountNickname, row.accountBucket);
    const cls = classifyAsset(row.securityType, row.metadataJson);
    if (bucket === "retirement") {
      retirement += mv;
      continue;
    }
    if (bucket === "529") {
      plan529 += mv;
      continue;
    }
    if (cls === "cash") brokerageCash += mv;
    else if (cls !== "option") brokerageInvested += mv;
  }

  const investable = brokerageCash + brokerageInvested + retirement + plan529;
  const realEstateEquity = opts.flavor === "main" ? householdRealEstateEquity(db) : null;
  const household = investable + (realEstateEquity != null && realEstateEquity > 0 ? realEstateEquity : 0);

  const posture: PhonePosture = {
    liquidCashPct: roundPct(brokerageCash, investable),
    top3ConcentrationPct: top3ConcentrationPct(opts.book),
    equitiesPct: roundPct(brokerageInvested, household),
    cashPct: roundPct(brokerageCash, household),
    retirementPct: roundPct(retirement, household),
    plan529Pct: roundPct(plan529, household),
  };
  if (realEstateEquity != null && household > 0) {
    posture.realEstatePct = roundPct(Math.max(0, realEstateEquity), household);
  }
  return posture;
}
